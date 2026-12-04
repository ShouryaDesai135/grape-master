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

function computeBrierEce(rows, cal) {
  const n = rows.length || 1;
  const pairs = rows.map((r) => ({ p: predictProb(r.features, cal), y: r.y }));
  let brier = 0;
  for (const item of pairs) brier += (item.p - item.y) ** 2;

  // 10 equal-mass (quantile) bins
  const sorted = [...pairs].sort((a, b) => a.p - b.p);
  const binCount = 10;
  const reliability = [];
  let ece = 0;
  for (let b = 0; b < binCount; b++) {
    const start = Math.floor((b * sorted.length) / binCount);
    const end = Math.floor(((b + 1) * sorted.length) / binCount);
    const slice = sorted.slice(start, end);
    if (!slice.length) continue;
    const meanPred = slice.reduce((s, x) => s + x.p, 0) / slice.length;
    const actualAcc = slice.reduce((s, x) => s + x.y, 0) / slice.length;
    ece += (slice.length / n) * Math.abs(actualAcc - meanPred);
    reliability.push({
      bin: `decile_${b + 1} (${slice[0].p.toFixed(2)}-${slice[slice.length - 1].p.toFixed(2)})`,
      count: slice.length,
      meanPred: Number(meanPred.toFixed(4)),
      actualAcc: Number(actualAcc.toFixed(4)),
    });
  }

  return {
    brierScore: Number((brier / n).toFixed(4)),
    ece: Number(ece.toFixed(4)),
    reliability,
  };
}

function bootstrapCalibration(rows, defaultCal, fittedCal, B = 1000) {
  let seed = 42;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = rows.length;
  const defBriers = [], fitBriers = [], diffBriers = [];
  const defEces = [], fitEces = [], diffEces = [];

  for (let b = 0; b < B; b++) {
    const sample = [];
    for (let i = 0; i < n; i++) sample.push(rows[Math.floor(rand() * n)]);
    const d = computeBrierEce(sample, defaultCal);
    const f = computeBrierEce(sample, fittedCal);
    defBriers.push(d.brierScore);
    fitBriers.push(f.brierScore);
    diffBriers.push(Number((f.brierScore - d.brierScore).toFixed(4)));
    defEces.push(d.ece);
    fitEces.push(f.ece);
    diffEces.push(Number((f.ece - d.ece).toFixed(4)));
  }

  const ci = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    return [Number(s[Math.floor(0.025 * B)].toFixed(4)), Number(s[Math.floor(0.975 * B)].toFixed(4))];
  };

  return {
    defaultBrierCI: ci(defBriers),
    fittedBrierCI: ci(fitBriers),
    pairedBrierDiffCI: ci(diffBriers),
    defaultEceCI: ci(defEces),
    fittedEceCI: ci(fitEces),
    pairedEceDiffCI: ci(diffEces),
  };
}

function evalCalibration(rows, cal) {
  const n = rows.length || 1;
  const { brierScore, ece, reliability } = computeBrierEce(rows, cal);
  const thresholds = [0.50, 0.60, 0.70, 0.75, 0.80, 0.90];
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
    brierScore,
    ece,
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
  const devDefault = evalCalibration(devRows, DEFAULT_CALIBRATION);
  const devAfter = evalCalibration(devRows, fittedCal);
  const goldAfter = evalCalibration(goldRows, fittedCal);
  const bootstrap = bootstrapCalibration(testRows, DEFAULT_CALIBRATION, fittedCal, 1000);

  const brierDiffIncludesZero = bootstrap.pairedBrierDiffCI[0] <= 0 && bootstrap.pairedBrierDiffCI[1] >= 0;
  const eceDiffIncludesZero = bootstrap.pairedEceDiffCI[0] <= 0 && bootstrap.pairedEceDiffCI[1] >= 0;
  const keepDefault = brierDiffIncludesZero && eceDiffIncludesZero;
  const decision = keepDefault
    ? 'REVERT / KEEP DEFAULT_CALIBRATION: refitting gave no statistically significant improvement (paired 95% CI includes 0). Confidence is routing-grade, not well calibrated.'
    : 'ADOPT fitted calibration coefficients (paired 95% CI excludes 0).';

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
    devDefault,
    devAfter,
    testBefore,
    testAfter,
    goldAfter,
    bootstrap,
    decision,
    keepDefault,
    fusionSensitivity,
    fusionNote: 'Image fusion weights (0.45/0.35/0.20) are heuristic and uncalibrated pending a labelled 100-case image+text dataset.',
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase3_calibration.json'), JSON.stringify(output, null, 2));

  const relRows = testAfter.reliability
    .filter((b) => b.count > 0)
    .map((b) => `| \`${b.bin}\` | ${b.count} | ${(b.meanPred * 100).toFixed(1)}% | ${(b.actualAcc * 100).toFixed(1)}% |`)
    .join('\n');

  const devCurveRows = devDefault.coverageVsAccuracy
    .map((c) => `| \`${c.threshold.toFixed(2)}\` | ${(c.coverage * 100).toFixed(1)}% (${c.acceptedCount}/${devDefault.n}) | ${(c.accuracy * 100).toFixed(1)}% |`)
    .join('\n');

  const curveRows = testBefore.coverageVsAccuracy
    .map((c) => `| \`${c.threshold.toFixed(2)}\` | ${(c.coverage * 100).toFixed(1)}% (${c.acceptedCount}/${testBefore.n}) | ${(c.accuracy * 100).toFixed(1)}% |`)
    .join('\n');

  const md = `# Phase C (T6) — Confidence Calibration & Threshold Analysis

*Auto-generated from \`results/phase3_calibration.json\` on ${output.timestamp}.*

> **Calibration Status:** **Routing-grade, not well calibrated.** ${decision}

## 1. Logistic Calibration Coefficients (\`vectorStore.js\`)
| Model | \`bias\` | \`vec\` | \`coverage\` | \`margin\` |
|---|---:|---:|---:|---:|
| Default (active) | ${DEFAULT_CALIBRATION.bias} | ${DEFAULT_CALIBRATION.vec} | ${DEFAULT_CALIBRATION.coverage} | ${DEFAULT_CALIBRATION.margin} |
| Refitted on \`dev\` (n=${devAfter.n}) | ${fittedCal.bias} | ${fittedCal.vec} | ${fittedCal.coverage} | ${fittedCal.margin} |

## 2. Test Split Metrics (\`n = ${testAfter.n}\`, 1,000-sample Bootstrap 95% CI, 10 equal-mass bins)
| Metric | Default [95% CI] | Refitted [95% CI] | Paired Diff (Refit − Default) [95% CI] |
|---|---:|---:|---:|
| Brier Score | ${testBefore.brierScore} [${bootstrap.defaultBrierCI.join(', ')}] | ${testAfter.brierScore} [${bootstrap.fittedBrierCI.join(', ')}] | [${bootstrap.pairedBrierDiffCI.join(', ')}] |
| ECE (10 deciles) | ${testBefore.ece} [${bootstrap.defaultEceCI.join(', ')}] | ${testAfter.ece} [${bootstrap.fittedEceCI.join(', ')}] | [${bootstrap.pairedEceDiffCI.join(', ')}] |

## 3. Reliability Table (Test Split, 10 Equal-Mass Bins)
| Decile Bin | Count | Mean Predicted | Empirical Accuracy |
|---|---:|---:|---:|
${relRows}

## 4. Coverage vs. Accuracy Curve (Default Coefficients)
### On \`dev\` (\`n = ${devDefault.n}\`)
| Threshold \`τ\` | Coverage | Accuracy on Accepted |
|---|---:|---:|
${devCurveRows}

### On \`test\` (\`n = ${testBefore.n}\`)
| Threshold \`τ\` | Coverage | Accuracy on Accepted |
|---|---:|---:|
${curveRows}

## 5. Image Fusion Weights & Rater Sheet
- **Heuristic notice:** ${output.fusionNote}
- **2-Rater Agreement Sheet:** Exported 100 test items to \`results/calibration_rater_sheet.csv\` for independent scoring.
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'calibration.md'), md);
  console.log('✅ T6 complete!', decision);
  console.log('   Paired Brier Diff CI:', bootstrap.pairedBrierDiffCI, '| Paired ECE Diff CI:', bootstrap.pairedEceDiffCI);
}

main().catch((err) => {
  console.error('❌ Phase 3 failed:', err);
  process.exit(1);
});
