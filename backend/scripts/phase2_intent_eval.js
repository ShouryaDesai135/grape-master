/**
 * phase2_intent_eval.js — Phase C (T5): Intent Classification Evaluation
 * ═══════════════════════════════════════════════════════════════════════
 *
 * 1. Evaluates Keyword, Embedding Centroid (curated eval_kb-derived phrases +
 *    margin rule), and Keyword-First-Then-Centroid on `test` (191) and
 *    `gold_heldout` (118) with 1,000-sample bootstrap 95% CIs for macro-F1.
 * 2. Computes per-class F1 and full 7x7 confusion matrices.
 * 3. Applies the T5 adoption gate: adopt only if test macro-F1 >= 0.60 AND
 *    lower CI bound exceeds keyword baseline; otherwise keep keyword routing
 *    and document intent classification as a known limitation.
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

const SEED = 42;
const CLASSES = ['disease', 'pest', 'fertilizer', 'irrigation', 'pruning', 'growth_regulator', 'general'];
const MARGIN_THRESHOLD = 0.03;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
    let fp = 0, fn = 0;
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

function bootstrapMacroF1CI(yTrue, yPred, labels, B = 1000) {
  const rand = mulberry32(SEED);
  const n = yTrue.length;
  const vals = [];
  for (let b = 0; b < B; b++) {
    const bt = [], bp = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n);
      bt.push(yTrue[idx]);
      bp.push(yPred[idx]);
    }
    vals.push(computeMetrics(bt, bp, labels).macroF1);
  }
  vals.sort((a, b) => a - b);
  return {
    ciLow: Number(vals[Math.floor(0.025 * B)].toFixed(4)),
    ciHigh: Number(vals[Math.floor(0.975 * B)].toFixed(4)),
  };
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  const splits = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, 'phase0_splits.json'), 'utf8'));
  const gold = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'backend/eval/gold_heldout.json'), 'utf8'));

  await initEmbeddingEngine();

  // Build centroids strictly from eval_kb (up to 15 per language/class when available, max 30 per class)
  const centroids = {};
  const centroidCounts = {};
  for (const cls of CLASSES) {
    const pool = splits.eval_kb.filter((r) => (r.category || 'general') === cls);
    const mrEx = pool.filter((r) => r.language === 'mr').slice(0, 15);
    const enEx = pool.filter((r) => r.language === 'en').slice(0, 15);
    const examples = [...mrEx, ...enEx];
    const vecs = [];
    for (const ex of examples) vecs.push(await generateEmbedding(normalizeText(ex.question)));
    centroids[cls] = meanVector(vecs);
    centroidCounts[cls] = vecs.length;
  }

  async function evalSet(items, name) {
    const yTrue = [];
    const yKw = [];
    const yEmb = [];
    const yHybrid = [];

    for (const item of items) {
      const truth = CLASSES.includes(item.category) ? item.category : 'general';
      yTrue.push(truth);

      const kwPred = mapIntentToCategory(classifyIntentByKeywords(item.question));
      yKw.push(kwPred);

      const vec = await generateEmbedding(normalizeText(item.question));
      const scored = CLASSES.map((cls) => ({ cls, score: dot(vec, centroids[cls]) }))
        .sort((a, b) => b.score - a.score);
      const margin = scored[0].score - (scored[1]?.score || 0);
      const embPred = margin < MARGIN_THRESHOLD ? 'general' : scored[0].cls;
      yEmb.push(embPred);

      // Keyword-first-then-centroid
      yHybrid.push(kwPred !== 'general' ? kwPred : embPred);
    }

    const mk = (pred) => ({
      ...computeMetrics(yTrue, pred, CLASSES),
      macroF1CI: bootstrapMacroF1CI(yTrue, pred, CLASSES),
    });

    return {
      name,
      keyword: mk(yKw),
      centroid: mk(yEmb),
      keywordFirstThenCentroid: mk(yHybrid),
    };
  }

  const testRes = await evalSet(splits.test, 'phase0_test');
  const goldRes = await evalSet(gold, 'gold_heldout');

  const bestCandidate = testRes.centroid.macroF1 >= testRes.keywordFirstThenCentroid.macroF1
    ? { name: 'centroid', res: testRes.centroid }
    : { name: 'keywordFirstThenCentroid', res: testRes.keywordFirstThenCentroid };

  const adopt = bestCandidate.res.macroF1 >= 0.60 && bestCandidate.res.macroF1CI.ciLow > testRes.keyword.macroF1;

  const output = {
    timestamp: new Date().toISOString(),
    classes: CLASSES,
    marginThreshold: MARGIN_THRESHOLD,
    centroidSampleCounts: centroidCounts,
    testSplit: testRes,
    goldHeldout: goldRes,
    gate: {
      bestCandidate: bestCandidate.name,
      bestMacroF1: bestCandidate.res.macroF1,
      bestCI: bestCandidate.res.macroF1CI,
      keywordBaselineMacroF1: testRes.keyword.macroF1,
      adopt,
      decision: adopt
        ? `ADOPT ${bestCandidate.name}`
        : 'KEEP keyword routing (centroid & hybrid did not reach macro-F1 >= 0.60); document intent classification as a known limitation.',
    },
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase2_intent_eval.json'), JSON.stringify(output, null, 2));

  const fmtCI = (m) => `${(m.macroF1 * 100).toFixed(1)}% [${(m.macroF1CI.ciLow * 100).toFixed(1)}%, ${(m.macroF1CI.ciHigh * 100).toFixed(1)}%]`;
  const renderClassTable = (kw, emb, hyb) =>
    CLASSES.map((c) => `| \`${c}\` | ${kw.perClass[c].support} | ${(kw.perClass[c].f1 * 100).toFixed(1)}% | ${(emb.perClass[c].f1 * 100).toFixed(1)}% | ${(hyb.perClass[c].f1 * 100).toFixed(1)}% |`).join('\n');

  const md = `# Phase C (T5) — Intent Classification Evaluation

*Auto-generated from \`results/phase2_intent_eval.json\` on ${output.timestamp}.*

## 1. Setup & Leakage Prevention
- **Centroids:** Built strictly from \`eval_kb\` (up to 15 MR + 15 EN examples per class), with margin threshold \`${MARGIN_THRESHOLD}\` returning \`general\`.
- **Label Audit:** 50-row sample documented in \`docs/intent_label_map.md\`.

## 2. Test Split Results (\`n = ${testRes.keyword.n}\`, 1,000-sample Bootstrap 95% CI)
| Classifier | Accuracy | Macro-F1 [95% CI] |
|---|---:|---:|
| Keyword (\`classifyIntentByKeywords\`) | ${(testRes.keyword.accuracy * 100).toFixed(1)}% | ${fmtCI(testRes.keyword)} |
| Centroid (with margin rule) | ${(testRes.centroid.accuracy * 100).toFixed(1)}% | ${fmtCI(testRes.centroid)} |
| Keyword-first-then-Centroid | ${(testRes.keywordFirstThenCentroid.accuracy * 100).toFixed(1)}% | ${fmtCI(testRes.keywordFirstThenCentroid)} |

### Per-Class F1 (Test Split)
| Intent | Support | Keyword F1 | Centroid F1 | Keyword+Centroid F1 |
|---|---:|---:|---:|---:|
${renderClassTable(testRes.keyword, testRes.centroid, testRes.keywordFirstThenCentroid)}

## 3. Independent \`gold_heldout.json\` Results (\`n = ${goldRes.keyword.n}\`)
| Classifier | Accuracy | Macro-F1 [95% CI] |
|---|---:|---:|
| Keyword | ${(goldRes.keyword.accuracy * 100).toFixed(1)}% | ${fmtCI(goldRes.keyword)} |
| Centroid | ${(goldRes.centroid.accuracy * 100).toFixed(1)}% | ${fmtCI(goldRes.centroid)} |
| Keyword-first-then-Centroid | ${(goldRes.keywordFirstThenCentroid.accuracy * 100).toFixed(1)}% | ${fmtCI(goldRes.keywordFirstThenCentroid)} |

## 4. Adoption Gate Decision
- **Decision:** **${output.gate.decision}**
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'intent_eval.md'), md);
  console.log('✅ T5 complete:', output.gate.decision);
  console.log('   Test Macro-F1:', { kw: testRes.keyword.macroF1, centroid: testRes.centroid.macroF1, hybrid: testRes.keywordFirstThenCentroid.macroF1 });
}

main().catch((err) => {
  console.error('❌ T5 failed:', err);
  process.exit(1);
});
