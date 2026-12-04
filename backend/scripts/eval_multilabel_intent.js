/**
 * eval_multilabel_intent.js — Train & Evaluate Multi-Label Intent Head
 * ════════════════════════════════════════════════════════════════════
 *
 * Reads `results/intent_multilabel_sheet.csv` (rows with non-empty `verified_intents`),
 * trains 7 one-vs-rest binary logistic classifiers on 384-dim MiniLM embeddings
 * from `eval_kb` rows, and evaluates macro-F1 / micro-F1 on `test` + `gold_heldout`.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initEmbeddingEngine, generateEmbedding } from '../services/embeddingEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const SHEET_PATH = path.join(ROOT_DIR, 'results/intent_multilabel_sheet.csv');
const OUT_JSON = path.join(ROOT_DIR, 'results/intent_multilabel_eval.json');

const CLASSES = ['disease', 'pest', 'fertilizer', 'irrigation', 'pruning', 'growth_regulator', 'general'];

function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

function trainBinaryLogistic(X, y, { epochs = 250, lr = 0.4, l2 = 0.002 } = {}) {
  const dim = X[0].length;
  const w = new Float64Array(dim);
  let b = 0;
  const n = X.length;
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Float64Array(dim);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      const xi = X[i];
      for (let d = 0; d < dim; d++) z += w[d] * xi[d];
      const err = sigmoid(z) - y[i];
      gb += err;
      for (let d = 0; d < dim; d++) gw[d] += err * xi[d];
    }
    b -= (lr * gb) / n;
    for (let d = 0; d < dim; d++) w[d] -= lr * (gw[d] / n + l2 * w[d]);
  }
  return { w, b };
}

function predictBinary({ w, b }, x) {
  let z = b;
  for (let d = 0; d < x.length; d++) z += w[d] * x[d];
  return sigmoid(z);
}

function computeMultiLabelMetrics(yTrueSets, yPredSets) {
  let microTp = 0;
  let microFp = 0;
  let microFn = 0;
  const perClass = {};

  for (const c of CLASSES) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (let i = 0; i < yTrueSets.length; i++) {
      const t = yTrueSets[i].has(c);
      const p = yPredSets[i].has(c);
      if (t && p) tp++;
      else if (!t && p) fp++;
      else if (t && !p) fn++;
    }
    microTp += tp;
    microFp += fp;
    microFn += fn;
    const prec = tp + fp > 0 ? tp / (tp + fp) : 0;
    const rec = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    perClass[c] = { support: tp + fn, precision: Number(prec.toFixed(4)), recall: Number(rec.toFixed(4)), f1: Number(f1.toFixed(4)) };
  }

  const macroF1 = Object.values(perClass).reduce((s, m) => s + m.f1, 0) / CLASSES.length;
  const microPrec = microTp + microFp > 0 ? microTp / (microTp + microFp) : 0;
  const microRec = microTp + microFn > 0 ? microTp / (microTp + microFn) : 0;
  const microF1 = microPrec + microRec > 0 ? (2 * microPrec * microRec) / (microPrec + microRec) : 0;
  return { macroF1: Number(macroF1.toFixed(4)), microF1: Number(microF1.toFixed(4)), perClass };
}

async function main() {
  if (!fs.existsSync(SHEET_PATH)) {
    throw new Error(`Missing ${SHEET_PATH}. Run intent_multilabel_prep.js first.`);
  }
  const raw = fs.readFileSync(SHEET_PATH, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const rows = lines.slice(1).map((line) => {
    const [id, split, language, original_category, question, suggested_intents, verified_intents] = parseCsvLine(line);
    const labels = String(verified_intents || '')
      .split(/[|,\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => CLASSES.includes(s));
    return { id, split, language, original_category, question, suggested_intents, labels };
  }).filter((r) => r.labels.length > 0);

  const trainRows = rows.filter((r) => r.split === 'eval_kb');
  const testRows = rows.filter((r) => r.split === 'test' || r.split === 'gold_heldout');

  if (trainRows.length < 20 || testRows.length < 20) {
    console.error(`Need >= 20 verified eval_kb rows and >= 20 verified test/gold rows in ${SHEET_PATH}. Currently: train=${trainRows.length}, test=${testRows.length}.`);
    process.exit(1);
  }

  await initEmbeddingEngine();
  for (const r of [...trainRows, ...testRows]) {
    r.vec = await generateEmbedding(r.question);
  }

  const XTrain = trainRows.map((r) => r.vec);
  const models = {};
  for (const c of CLASSES) {
    const y = trainRows.map((r) => (r.labels.includes(c) ? 1 : 0));
    models[c] = trainBinaryLogistic(XTrain, y);
  }

  const yTrue = testRows.map((r) => new Set(r.labels));
  const yPred = testRows.map((r) => {
    const scored = CLASSES.map((c) => ({ c, p: predictBinary(models[c], r.vec) })).sort((a, b) => b.p - a.p);
    const picked = scored.filter((s) => s.p >= 0.40).map((s) => s.c);
    return new Set(picked.length ? picked : [scored[0].c]);
  });

  const metrics = computeMultiLabelMetrics(yTrue, yPred);
  const report = {
    timestamp: new Date().toISOString(),
    trainCount: trainRows.length,
    evalCount: testRows.length,
    ...metrics,
  };
  fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log('Multi-label Intent Eval:', JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
