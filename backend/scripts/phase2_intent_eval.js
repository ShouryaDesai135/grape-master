/**
 * phase2_intent_eval.js — Phase 2: Intent Classification Evaluation (T12)
 * ════════════════════════════════════════════════════════════════════════
 *
 * 1. Maps KB categories -> canonical 7-class intent labels:
 *    { disease, pest, fertilizer, irrigation, pruning, growth_regulator, general }
 * 2. Exports a 50-row audit sample from eval_kb for manual mapping verification.
 * 3. Builds embedding centroids STRICTLY from the `eval_kb` split (no dev/test leakage).
 * 4. Evaluates Keyword (`classifyIntentByKeywords`) vs. Embedding Centroids on the
 *    held-out `test` split (191 rows) and `gold_heldout` (118 rows).
 * 5. Reports per-class F1, macro-F1, accuracy, and confusion matrices.
 * 6. Writes raw results to results/phase2_intent_eval.json and generates docs/intent_eval.md.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initEmbeddingEngine, generateEmbedding } from '../services/embeddingEngine.js';
import { classifyIntentByKeywords, normalizeText } from '../services/nlp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RESULTS_DIR = path.join(ROOT_DIR, 'results');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const CLASSES = ['disease', 'pest', 'fertilizer', 'irrigation', 'pruning', 'growth_regulator', 'general'];

function mapIntentToCategory(intent) {
  if (intent === 'disease_diagnosis' || intent === 'treatment') return 'disease';
  if (intent === 'general_query') return 'general';
  return CLASSES.includes(intent) ? intent : 'general';
}

function meanVector(vectors) {
  const dim = vectors[0].length;
  const out = new Float32Array(dim);
  for (const v of vectors) for (let i = 0; i < dim; i++) out[i] += v[i];
  let norm = 0;
  for (let i = 0; i < dim; i++) {
    out[i] /= vectors.length;
    norm += out[i] * out[i];
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dim; i++) out[i] /= norm;
  return out;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function computeMetrics(yTrue, yPred, labels) {
  const idxMap = new Map(labels.map((l, i) => [l, i]));
  const n = labels.length;
  const cm = Array.from({ length: n }, () => Array(n).fill(0));
  let correct = 0;

  for (let i = 0; i < yTrue.length; i++) {
    const t = idxMap.get(yTrue[i]);
    const p = idxMap.get(yPred[i]);
    if (t != null && p != null) {
      cm[t][p]++;
      if (t === p) correct++;
    }
  }

  const perClass = {};
  let f1Sum = 0;
  for (let c = 0; c < n; c++) {
    const tp = cm[c][c];
    let fp = 0;
    let fn = 0;
    for (let r = 0; r < n; r++) {
      if (r !== c) {
        fp += cm[r][c];
        fn += cm[c][r];
      }
    }
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    f1Sum += f1;
    perClass[labels[c]] = {
      support: tp + fn,
      precision: Number(precision.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1: Number(f1.toFixed(4)),
    };
  }

  return {
    n: yTrue.length,
    accuracy: Number((correct / (yTrue.length || 1)).toFixed(4)),
    macroF1: Number((f1Sum / n).toFixed(4)),
    perClass,
    confusionMatrix: cm,
  };
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  const splits = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, 'phase0_splits.json'), 'utf8'));
  const gold = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'backend/eval/gold_heldout.json'), 'utf8'));

  await initEmbeddingEngine();

  // 1. Export 50-row category-mapping audit sample from eval_kb
  const audit50 = splits.eval_kb.slice(0, 50).map((r, i) => ({
    index: i,
    question: r.question,
    language: r.language,
    labeledCategory: r.category,
    keywordIntent: mapIntentToCategory(classifyIntentByKeywords(r.question)),
  }));
  fs.writeFileSync(path.join(RESULTS_DIR, 'phase2_category_audit_50.json'), JSON.stringify(audit50, null, 2));

  // 2. Build centroids strictly from eval_kb (up to 25 examples per class)
  console.log('⏳ Building embedding centroids from eval_kb split only...');
  const centroids = {};
  const centroidCounts = {};
  for (const cls of CLASSES) {
    const examples = splits.eval_kb.filter((r) => (r.category || 'general') === cls).slice(0, 25);
    const vecs = [];
    for (const ex of examples) {
      vecs.push(await generateEmbedding(normalizeText(ex.question)));
    }
    centroids[cls] = meanVector(vecs);
    centroidCounts[cls] = vecs.length;
  }

  async function evalSet(items, name) {
    const yTrue = [];
    const yKw = [];
    const yEmb = [];

    for (const item of items) {
      const truth = CLASSES.includes(item.category) ? item.category : 'general';
      yTrue.push(truth);

      const kwPred = mapIntentToCategory(classifyIntentByKeywords(item.question));
      yKw.push(kwPred);

      const vec = await generateEmbedding(normalizeText(item.question));
      let bestCls = 'general';
      let bestScore = -1;
      for (const cls of CLASSES) {
        const s = dot(vec, centroids[cls]);
        if (s > bestScore) {
          bestScore = s;
          bestCls = cls;
        }
      }
      yEmb.push(bestCls);
    }

    return {
      name,
      keyword: computeMetrics(yTrue, yKw, CLASSES),
      embedding: computeMetrics(yTrue, yEmb, CLASSES),
    };
  }

  console.log('⏳ Evaluating Keyword vs. Embedding Centroids on test split (191) and gold_heldout (118)...');
  const testRes = await evalSet(splits.test, 'phase0_test');
  const goldRes = await evalSet(gold, 'gold_heldout');

  const macroDelta = Number((testRes.embedding.macroF1 - testRes.keyword.macroF1).toFixed(4));
  const adoptEmbedding = macroDelta > 0.02;

  const output = {
    timestamp: new Date().toISOString(),
    classes: CLASSES,
    centroidSampleCounts: centroidCounts,
    testSplit: testRes,
    goldHeldout: goldRes,
    gate: {
      macroF1DeltaOnTest: macroDelta,
      adoptEmbedding,
      decision: adoptEmbedding
        ? 'ADOPT embedding-centroid classifier (beats keyword macro-F1 by > 0.02)'
        : 'KEEP keyword fallback (embedding did not beat keyword macro-F1 by > 0.02)',
    },
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase2_intent_eval.json'), JSON.stringify(output, null, 2));

  const renderClassTable = (kw, emb) =>
    CLASSES.map((c) => {
      const k = kw.perClass[c];
      const e = emb.perClass[c];
      return `| \`${c}\` | ${k.support} | ${(k.f1 * 100).toFixed(1)}% | ${(e.f1 * 100).toFixed(1)}% |`;
    }).join('\n');

  const md = `# Phase 2 — Intent Classification Evaluation (T12)

*Auto-generated from \`results/phase2_intent_eval.json\` on ${output.timestamp}.*

## 1. Setup & Leakage Prevention
- **Centroids built strictly from:** \`eval_kb\` split (up to 25 examples per class).
- **50-row category-mapping audit sample:** \`results/phase2_category_audit_50.json\`.

## 2. Test Split Results (\`n = ${testRes.keyword.n}\`)
| Classifier | Accuracy | Macro-F1 |
|---|---:|---:|
| Keyword (\`classifyIntentByKeywords\`) | ${(testRes.keyword.accuracy * 100).toFixed(1)}% | ${(testRes.keyword.macroF1 * 100).toFixed(1)}% |
| Embedding Centroids (\`eval_kb\`) | ${(testRes.embedding.accuracy * 100).toFixed(1)}% | ${(testRes.embedding.macroF1 * 100).toFixed(1)}% |

### Per-Class F1 (Test Split)
| Intent | Support | Keyword F1 | Embedding F1 |
|---|---:|---:|---:|
${renderClassTable(testRes.keyword, testRes.embedding)}

## 3. Independent \`gold_heldout.json\` Results (\`n = ${goldRes.keyword.n}\`)
| Classifier | Accuracy | Macro-F1 |
|---|---:|---:|
| Keyword | ${(goldRes.keyword.accuracy * 100).toFixed(1)}% | ${(goldRes.keyword.macroF1 * 100).toFixed(1)}% |
| Embedding Centroids | ${(goldRes.embedding.accuracy * 100).toFixed(1)}% | ${(goldRes.embedding.macroF1 * 100).toFixed(1)}% |

## 4. Adoption Gate Decision
- **Macro-F1 delta on test:** \`${macroDelta >= 0 ? '+' : ''}${macroDelta}\`
- **Decision:** **${output.gate.decision}**
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'intent_eval.md'), md);
  console.log('✅ Phase 2 complete:', output.gate.decision);
  console.log(`   Test Macro-F1: Keyword=${testRes.keyword.macroF1}, Embedding=${testRes.embedding.macroF1}`);
  console.log(`   Gold Macro-F1: Keyword=${goldRes.keyword.macroF1}, Embedding=${goldRes.embedding.macroF1}`);
}

main().catch((err) => {
  console.error('❌ Phase 2 failed:', err);
  process.exit(1);
});
