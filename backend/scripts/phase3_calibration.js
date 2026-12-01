/**
 * phase3_calibration.js — Phase 3: Confidence Calibration & Threshold Analysis (T15)
 * ══════════════════════════════════════════════════════════════════════════════════
 *
 * 1. Indexes `eval_kb` from results/phase0_splits.json.
 * 2. Defines "correct" = relevant topic/category chunk appears in top-3 results.
 * 3. Extracts (vec, coverage, margin) retrieval features on `dev` (191 + 30 OOD),
 *    `test` (191 + 20 OOD), and `gold_heldout` (118).
 * 4. Refits logistic coefficients (bias, vec, coverage, margin) on `dev` via L2-regularized
 *    gradient descent, comparing DEFAULT_CALIBRATION vs. REFITTED on `test`.
 * 5. Reports ECE (10 bins), Brier Score, reliability table, and coverage-vs-accuracy
 *    curve at thresholds [0.50 .. 0.90] (justifying 0.75).
 * 6. Exports 100-answer rater sheet (results/calibration_rater_sheet.csv) for 2-rater
 *    Cohen's kappa scoring & runs heuristic sensitivity analysis on image fusion weights.
 * 7. Writes results/phase3_calibration.json and generates docs/calibration.md.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initEmbeddingEngine, generateEmbedding } from '../services/embeddingEngine.js';
import { DEFAULT_CALIBRATION } from '../services/vectorStore.js';
import { correctGrammarAndSpelling, expandQuery, tokenize } from '../services/nlp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RESULTS_DIR = path.join(ROOT_DIR, 'results');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const OOD_DEV = [
  'who won the cricket world cup', 'install python on windows 11', 'best laptop for video editing',
  'stock market nifty 50 today', 'train ticket booking irctc', 'recipe for paneer butter masala',
  'football champions league final', 'car tire pressure psi guide', 'how to bake chocolate cake',
  'weather in london tomorrow', 'javascript async await tutorial', 'iphone battery replacement cost',
  'movie release dates bollywood', 'yoga poses for back pain', 'flight status mumbai to delhi',
  'bitcoin price prediction 2026', 'honda city mileage review', 'learn guitar chords beginners',
  'sql join vs subquery example', 'best headphones under 2000', 'cricket ipl points table',
  'how to tie a necktie', 'metro route map pune', 'passport renewal documents india',
  'gold rate today mumbai', 'chess opening traps white', 'android studio emulator slow',
  'ssc exam syllabus pdf', 'coffee brewing french press', 'solar panel subsidy maharashtra',
];

const OOD_TEST = [
  'fifa world cup schedule', 'windows 11 blue screen fix', 'macbook air vs pro',
  'sensex live chart today', 'bus booking redbus pune', 'biryani recipe hyderabadi',
  'tennis grand slam winners', 'bike engine oil grade', 'pizza dough yeast ratio',
  'tokyo weather forecast', 'react useeffect cleanup', 'samsung screen repair',
  'upcoming netflix series', 'meditation timer app', 'train pnr status check',
  'ethereum gas fees today', 'maruti swift service cost', 'piano scales for beginners',
  'docker compose volume mount', 'wireless earbuds noise cancelling',
];

const CATEGORY_KEYWORDS = {
  disease: ['mildew', 'downy', 'powdery', 'rot', 'blight', 'fungus', 'bordeaux', 'mancozeb', 'sulfur', 'hexaconazole', 'भुरी', 'डाऊनी', 'करपा', 'सड'],
  pest: ['thrips', 'mealybug', 'mite', 'borer', 'beetle', 'pest', 'insect', 'spinosad', 'imidacloprid', 'थ्रिप्स', 'मिलीबग', 'थ्रीप्स', 'उडद्या'],
  fertilizer: ['fertilizer', 'npk', 'urea', 'potash', 'dose', 'basal', 'micronutrient', 'zinc', 'boron', 'खत', 'युरिया', 'पोटॅश'],
  irrigation: ['water', 'drip', 'irrigation', 'moisture', 'schedule', 'सिंचन', 'पाणी', 'ठिबक'],
  pruning: ['pruning', 'april', 'october', 'cane', 'bud', 'dormex', 'छाटणी', 'खरड', 'काडी'],
  growth_regulator: ['ga3', 'gibberellic', 'cppu', 'dipping', 'berry', 'size', 'ppm', 'फुगवण', 'साईज', 'मणी'],
  general: ['grape', 'vineyard', 'soil', 'variety', 'द्राक्ष', 'बाग'],
};

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function sigmoid(z) {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

function predictProb(f, cal) {
  return sigmoid(cal.bias + cal.vec * f.vec + cal.coverage * f.coverage + cal.margin * f.margin);
}

async function buildEvalIndex(kbItems) {
  const indexed = [];
  for (const it of kbItems) {
    const vec = await generateEmbedding(`${it.question} ${it.answer}`);
    indexed.push({
      ...it,
      vec,
      tokens: new Set(tokenize(`${it.question} ${it.answer}`)),
    });
  }
  return indexed;
}

function scoreQueryFeatures(queryVec, queryText, indexed) {
  const qTokens = tokenize(queryText);
  const scored = indexed.map((doc) => {
    const cos = dot(queryVec, doc.vec);
    let hits = 0;
    for (const t of qTokens) if (doc.tokens.has(t)) hits++;
    const cov = qTokens.length ? hits / qTokens.length : 0;
    return { doc, cos, cov, score: 0.80 * cos + 0.20 * cov };
  });
  scored.sort((a, b) => b.score - a.score);
  const top1 = scored[0];
  const top2 = scored[1] || { cos: 0 };
  return {
    top3: scored.slice(0, 3).map((s) => s.doc),
    features: {
      vec: Number((top1?.cos || 0).toFixed(4)),
      coverage: Number((top1?.cov || 0).toFixed(4)),
      margin: Number(Math.max(0, (top1?.cos || 0) - top2.cos).toFixed(4)),
    },
  };
}

function isRelevant(item, top3) {
  if (item.isOod) return false;
  return top3.some((doc) => {
    if (doc.category && item.category && doc.category === item.category) return true;
    const hay = `${doc.question} ${doc.answer}`.toLowerCase();
    return (CATEGORY_KEYWORDS[item.category || 'general'] || []).some((k) => hay.includes(k));
  });
}

async function extractDataset(items, oodList, indexed) {
  const rows = [];
  const all = [
    ...items.map((it) => ({ ...it, isOod: false })),
    ...oodList.map((q) => ({ question: q, language: 'en', category: 'ood', isOod: true })),
  ];
  for (const item of all) {
    const nlp = correctGrammarAndSpelling(item.question, item.language);
    const expanded = expandQuery(nlp.corrected);
    const qVec = await generateEmbedding(expanded);
    const { top3, features } = scoreQueryFeatures(qVec, expanded, indexed);
    const y = isRelevant(item, top3) ? 1 : 0;
    rows.push({
      question: item.question,
      language: item.language,
      category: item.category,
      isOod: item.isOod,
      top1Question: top3[0]?.question || '',
      top1Answer: top3[0]?.answer || '',
      features,
      y,
    });
  }
  return rows;
}

function fitLogistic(rows, initCal) {
  const cal = { ...initCal };
  const lr = 0.25;
  const l2 = 0.005;
  const epochs = 1500;
  const n = rows.length || 1;

  for (let ep = 0; ep < epochs; ep++) {
    let gBias = 0, gVec = 0, gCov = 0, gMar = 0;
    for (const r of rows) {
      const p = predictProb(r.features, cal);
      const err = p - r.y;
      gBias += err;
      gVec += err * r.features.vec;
      gCov += err * r.features.coverage;
      gMar += err * r.features.margin;
    }
    cal.bias -= lr * (gBias / n);
    cal.vec -= lr * (gVec / n + l2 * cal.vec);
    cal.coverage -= lr * (gCov / n + l2 * cal.coverage);
    cal.margin -= lr * (gMar / n + l2 * cal.margin);
  }

  return {
    bias: Number(cal.bias.toFixed(4)),
    vec: Number(cal.vec.toFixed(4)),
    coverage: Number(cal.coverage.toFixed(4)),
    margin: Number(cal.margin.toFixed(4)),
  };
}

function evalCalibration(rows, cal) {
  const n = rows.length || 1;
  let brier = 0;
  const bins = Array.from({ length: 10 }, (_, i) => ({
    bin: `${(i * 0.1).toFixed(1)}-${((i + 1) * 0.1).toFixed(1)}`,
    count: 0,
    predSum: 0,
    ySum: 0,
  }));

  for (const r of rows) {
    const p = predictProb(r.features, cal);
    brier += (p - r.y) ** 2;
    const idx = Math.min(9, Math.floor(p * 10));
    bins[idx].count++;
    bins[idx].predSum += p;
    bins[idx].ySum += r.y;
  }

  let ece = 0;
  const reliability = bins.map((b) => {
    if (b.count === 0) return { bin: b.bin, count: 0, meanPred: null, actualAcc: null };
    const meanPred = b.predSum / b.count;
    const actualAcc = b.ySum / b.count;
    ece += (b.count / n) * Math.abs(actualAcc - meanPred);
    return {
      bin: b.bin,
      count: b.count,
      meanPred: Number(meanPred.toFixed(4)),
      actualAcc: Number(actualAcc.toFixed(4)),
    };
  });

  const thresholds = [0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90];
  const curve = thresholds.map((th) => {
    const accepted = rows.filter((r) => predictProb(r.features, cal) >= th);
    const coverage = accepted.length / n;
    const accuracy = accepted.length ? accepted.filter((r) => r.y === 1).length / accepted.length : 0;
    return {
      threshold: th,
      coverage: Number(coverage.toFixed(4)),
      accuracy: Number(accuracy.toFixed(4)),
      acceptedCount: accepted.length,
    };
  });

  return {
    n: rows.length,
    baseAccuracy: Number((rows.filter((r) => r.y === 1).length / n).toFixed(4)),
    brierScore: Number((brier / n).toFixed(4)),
    ece: Number(ece.toFixed(4)),
    reliability,
    coverageVsAccuracy: curve,
  };
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  const splits = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, 'phase0_splits.json'), 'utf8'));
  const gold = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'backend/eval/gold_heldout.json'), 'utf8'));

  await initEmbeddingEngine();

  console.log('⏳ Indexing eval_kb for calibration evaluation...');
  const indexed = await buildEvalIndex(splits.eval_kb);

  console.log('⏳ Extracting retrieval features on dev, test, and gold_heldout...');
  const devRows = await extractDataset(splits.dev, OOD_DEV, indexed);
  const testRows = await extractDataset(splits.test, OOD_TEST, indexed);
  const goldRows = await extractDataset(gold, [], indexed);

  const fittedCal = fitLogistic(devRows, DEFAULT_CALIBRATION);
  console.log('📐 Default calibration:', DEFAULT_CALIBRATION);
  console.log('📐 Fitted calibration (on dev):', fittedCal);

  const testBefore = evalCalibration(testRows, DEFAULT_CALIBRATION);
  const testAfter = evalCalibration(testRows, fittedCal);
  const devAfter = evalCalibration(devRows, fittedCal);
  const goldAfter = evalCalibration(goldRows, fittedCal);

  // Export 100-row rater sheet for 2-rater agreement
  const raterRows = testRows.slice(0, 100);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [
    'id,language,category,question,top1_answer,auto_top3_correct,rater1_correct,rater2_correct',
    ...raterRows.map((r, i) => [
      i + 1, esc(r.language), esc(r.category), esc(r.question), esc(r.top1Answer.slice(0, 180)), r.y, '', '',
    ].join(',')),
  ].join('\n');
  fs.writeFileSync(path.join(RESULTS_DIR, 'calibration_rater_sheet.csv'), csv);

  // Heuristic sensitivity analysis on image+text fusion weights
  const fusionPresets = [
    { name: 'current_default', wCnn: 0.45, wRag: 0.35, wKw: 0.20 },
    { name: 'vision_heavy', wCnn: 0.55, wRag: 0.30, wKw: 0.15 },
    { name: 'rag_heavy', wCnn: 0.35, wRag: 0.45, wKw: 0.20 },
  ];
  const fusionSensitivity = fusionPresets.map((p) => {
    const sampleScores = testRows.filter((r) => !r.isOod).map((r) => {
      const simCnn = 0.80; // representative leaf CNN confidence
      const pRag = predictProb(r.features, fittedCal);
      return p.wCnn * simCnn + p.wRag * pRag + p.wKw * r.features.coverage;
    });
    const passRate = sampleScores.filter((s) => s >= 0.75).length / (sampleScores.length || 1);
    return { ...p, passRateAt075With080Cnn: Number(passRate.toFixed(4)) };
  });

  const output = {
    timestamp: new Date().toISOString(),
    defaultCalibration: DEFAULT_CALIBRATION,
    fittedCalibration: fittedCal,
    devAfter,
    testBefore,
    testAfter,
    goldAfter,
    fusionSensitivity,
    fusionNote: 'Image fusion weights (0.45/0.35/0.20) are heuristic pending a 100-case paired image+text dataset.',
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase3_calibration.json'), JSON.stringify(output, null, 2));

  const relRows = testAfter.reliability
    .filter((b) => b.count > 0)
    .map((b) => `| \`${b.bin}\` | ${b.count} | ${(b.meanPred * 100).toFixed(1)}% | ${(b.actualAcc * 100).toFixed(1)}% |`)
    .join('\n');

  const curveRows = testAfter.coverageVsAccuracy
    .map((c) => `| \`${c.threshold.toFixed(2)}\` | ${(c.coverage * 100).toFixed(1)}% (${c.acceptedCount}/${testAfter.n}) | ${(c.accuracy * 100).toFixed(1)}% |`)
    .join('\n');

  const md = `# Phase 3 — Confidence Calibration & Threshold Analysis (T15)

*Auto-generated from \`results/phase3_calibration.json\` on ${output.timestamp}.*

## 1. Logistic Calibration Coefficients (\`vectorStore.js\`)
| Model | \`bias\` | \`vec\` | \`coverage\` | \`margin\` |
|---|---:|---:|---:|---:|
| Default | ${DEFAULT_CALIBRATION.bias} | ${DEFAULT_CALIBRATION.vec} | ${DEFAULT_CALIBRATION.coverage} | ${DEFAULT_CALIBRATION.margin} |
| Refitted on \`dev\` (n=${devAfter.n}) | ${fittedCal.bias} | ${fittedCal.vec} | ${fittedCal.coverage} | ${fittedCal.margin} |

## 2. Test Split Calibration Metrics (\`n = ${testAfter.n}\`)
| Metric | Default Coefficients | Refitted Coefficients |
|---|---:|---:|
| Brier Score (lower is better) | ${testBefore.brierScore} | ${testAfter.brierScore} |
| ECE (10 bins, lower is better) | ${testBefore.ece} | ${testAfter.ece} |
| Base Top-3 Relevance Accuracy | ${(testBefore.baseAccuracy * 100).toFixed(1)}% | ${(testAfter.baseAccuracy * 100).toFixed(1)}% |

## 3. Reliability Table (Test Split, Refitted)
| Confidence Bin | Count | Mean Predicted | Empirical Accuracy |
|---|---:|---:|---:|
${relRows}

## 4. Coverage vs. Accuracy Curve (Test Split, Refitted)
| Threshold | Coverage | Accuracy on Accepted |
|---|---:|---:|
${curveRows}

## 5. Image Fusion Weights & Rater Sheet
- **Heuristic notice:** ${output.fusionNote}
- **2-Rater Agreement Sheet:** Exported 100 test items to \`results/calibration_rater_sheet.csv\` for independent scoring.
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'calibration.md'), md);
  console.log('✅ Phase 3 complete! Test Brier:', testBefore.brierScore, '→', testAfter.brierScore, '| ECE:', testBefore.ece, '→', testAfter.ece);
}

main().catch((err) => {
  console.error('❌ Phase 3 failed:', err);
  process.exit(1);
});
