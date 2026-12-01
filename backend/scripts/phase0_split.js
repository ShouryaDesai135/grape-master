/**
 * phase0_split.js — Phase 0: Group-Aware Evaluation Protocol
 * ═══════════════════════════════════════════════════════════
 *
 * 1. Embeds all 1,275 Q&A pairs from data/farmer_qa_cleaned.json using the
 *    multilingual embedder (Xenova/paraphrase-multilingual-MiniLM-L12-v2).
 * 2. Clusters near-duplicates (cosine similarity > 0.95) via Union-Find so
 *    that every cluster stays in a single split (no leakage).
 * 3. Deterministically (seed=42) assigns clusters to:
 *      - 70% Evaluation KB  (eval_kb)
 *      - 15% Dev            (dev)
 *      - 15% Test           (test)
 *    while preserving eval/gold_heldout.json (118) as a second test set.
 * 4. Writes raw outputs to results/phase0_splits.json and
 *    results/phase0_manifest.json, then generates docs/evaluation_protocol.md.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { initEmbeddingEngine, generateEmbedding, EMBEDDING_MODEL } from '../services/embeddingEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RESULTS_DIR = path.join(ROOT_DIR, 'results');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const SEED = 42;
const SIM_THRESHOLD = 0.95;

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

function shuffleWithSeed(arr, seed) {
  const copy = [...arr];
  const rand = mulberry32(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

class UnionFind {
  constructor(n) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(x) {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[rb] = ra;
  }
}

function countBy(items, field) {
  const counts = {};
  for (const item of items) {
    const k = item[field] || 'unknown';
    counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}

function safeExec(cmd) {
  try {
    return execSync(cmd, { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  const qaPath = path.join(ROOT_DIR, 'backend/data/farmer_qa_cleaned.json');
  const goldPath = path.join(ROOT_DIR, 'backend/eval/gold_heldout.json');

  const qa = JSON.parse(fs.readFileSync(qaPath, 'utf8'));
  const gold = JSON.parse(fs.readFileSync(goldPath, 'utf8'));

  console.log(`📚 Loaded ${qa.length} Q&A pairs and ${gold.length} gold held-out queries.`);
  await initEmbeddingEngine();

  console.log('⏳ Computing normalized question embeddings for near-duplicate clustering...');
  const vectors = [];
  for (let i = 0; i < qa.length; i++) {
    const vec = await generateEmbedding(qa[i].question || '');
    vectors.push(vec);
    if ((i + 1) % 300 === 0 || i + 1 === qa.length) {
      console.log(`   ... embedded ${i + 1}/${qa.length}`);
    }
  }

  console.log(`⏳ Clustering near-duplicates (cosine > ${SIM_THRESHOLD})...`);
  const uf = new UnionFind(qa.length);
  let duplicateEdges = 0;
  for (let i = 0; i < qa.length; i++) {
    const vi = vectors[i];
    for (let j = i + 1; j < qa.length; j++) {
      if (dot(vi, vectors[j]) > SIM_THRESHOLD) {
        uf.union(i, j);
        duplicateEdges++;
      }
    }
  }

  const clusterMap = new Map();
  for (let i = 0; i < qa.length; i++) {
    const root = uf.find(i);
    if (!clusterMap.has(root)) clusterMap.set(root, []);
    clusterMap.get(root).push({ id: i, ...qa[i] });
  }

  const clusters = Array.from(clusterMap.values());
  const multiItemClusters = clusters.filter((c) => c.length > 1);
  console.log(`✅ Formed ${clusters.length} clusters (${multiItemClusters.length} multi-item near-duplicate clusters, ${duplicateEdges} edges).`);

  // Deterministic group-aware split: 70% eval_kb, 15% dev, 15% test
  const shuffledClusters = shuffleWithSeed(clusters, SEED);
  const total = qa.length;
  const targetKb = Math.round(total * 0.70);
  const targetDev = Math.round(total * 0.15);

  const evalKb = [];
  const dev = [];
  const test = [];

  for (const cluster of shuffledClusters) {
    if (evalKb.length < targetKb) {
      evalKb.push(...cluster);
    } else if (dev.length < targetDev) {
      dev.push(...cluster);
    } else {
      test.push(...cluster);
    }
  }

  const cpus = os.cpus();
  const environment = {
    timestamp: new Date().toISOString(),
    gitCommit: safeExec('git rev-parse --short HEAD'),
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.release()} (${os.arch()})`,
    cpu: cpus[0]?.model || 'unknown',
    cpuCores: cpus.length,
    totalRamGB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
    embeddingModel: EMBEDDING_MODEL,
    seed: SEED,
    nearDuplicateThreshold: SIM_THRESHOLD,
  };

  const summary = {
    totalRows: qa.length,
    goldHeldoutRows: gold.length,
    totalClusters: clusters.length,
    multiItemClusters: multiItemClusters.length,
    duplicateEdges,
    splits: {
      eval_kb: {
        count: evalKb.length,
        pct: Number(((evalKb.length / qa.length) * 100).toFixed(2)),
        languages: countBy(evalKb, 'language'),
        categories: countBy(evalKb, 'category'),
      },
      dev: {
        count: dev.length,
        pct: Number(((dev.length / qa.length) * 100).toFixed(2)),
        languages: countBy(dev, 'language'),
        categories: countBy(dev, 'category'),
      },
      test: {
        count: test.length,
        pct: Number(((test.length / qa.length) * 100).toFixed(2)),
        languages: countBy(test, 'language'),
        categories: countBy(test, 'category'),
      },
      gold_heldout: {
        count: gold.length,
        languages: countBy(gold, 'language'),
        categories: countBy(gold, 'category'),
      },
    },
  };

  const manifest = { environment, summary };
  fs.writeFileSync(path.join(RESULTS_DIR, 'phase0_manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(
    path.join(RESULTS_DIR, 'phase0_splits.json'),
    JSON.stringify({ environment, summary, eval_kb: evalKb, dev, test }, null, 2)
  );

  // Generate docs/evaluation_protocol.md strictly from results/phase0_manifest.json
  const md = `# Phase 0 — Evaluation Protocol & Group-Aware Splits

*Auto-generated from \`results/phase0_manifest.json\` on ${environment.timestamp}.*

## 1. Reproducibility & Environment
| Parameter | Value |
|---|---|
| Git Commit | \`${environment.gitCommit}\` |
| Seed | \`${environment.seed}\` |
| Near-Duplicate Threshold | Cosine > \`${environment.nearDuplicateThreshold}\` |
| Embedding Model | \`${environment.embeddingModel}\` |
| Node.js | \`${environment.nodeVersion}\` |
| OS / Arch | \`${environment.platform}\` |
| CPU | ${environment.cpu} (${environment.cpuCores} cores) |
| RAM | ${environment.totalRamGB} GB |

## 2. Clustering & Leakage Prevention
- **Source Q&A Pairs:** ${summary.totalRows} (\`backend/data/farmer_qa_cleaned.json\`)
- **Connected-Component Clusters:** ${summary.totalClusters} (${summary.multiItemClusters} multi-item clusters from ${summary.duplicateEdges} similarity edges > ${environment.nearDuplicateThreshold})
- **Guarantee:** Every near-duplicate cluster is assigned atomically to a single split.
- **Independent Test Set:** \`backend/eval/gold_heldout.json\` (${summary.goldHeldoutRows} questions) is kept completely separate.

## 3. Split Summary
| Split | Rows | Share | Languages |
|---|---:|---:|---|
| \`eval_kb\` | ${summary.splits.eval_kb.count} | ${summary.splits.eval_kb.pct}% | \`${JSON.stringify(summary.splits.eval_kb.languages)}\` |
| \`dev\` | ${summary.splits.dev.count} | ${summary.splits.dev.pct}% | \`${JSON.stringify(summary.splits.dev.languages)}\` |
| \`test\` | ${summary.splits.test.count} | ${summary.splits.test.pct}% | \`${JSON.stringify(summary.splits.test.languages)}\` |
| \`gold_heldout\` | ${summary.splits.gold_heldout.count} | — | \`${JSON.stringify(summary.splits.gold_heldout.languages)}\` |
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'evaluation_protocol.md'), md);
  console.log('✅ Wrote results/phase0_manifest.json, results/phase0_splits.json, and docs/evaluation_protocol.md');
}

main().catch((err) => {
  console.error('❌ Phase 0 failed:', err);
  process.exit(1);
});
