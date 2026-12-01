/**
 * phase1_data_and_hindi.js — Phase 1: KB Hygiene, Hindi Baseline, 300+ Hindi Expansion & Eval
 * ═════════════════════════════════════════════════════════════════════════════════════════════
 *
 * 1. Cleans eval_kb (from results/phase0_splits.json):
 *      - Strips bracketed [source] tags into `source`
 *      - Drops empty/corrupt or topic-mismatched rows
 *      - Logs exact counts before & after
 * 2. Generates 35 independent Hindi gold questions (5 per category, verified: false)
 *    saved to backend/eval/hindi_gold_draft.json (or loads if already present).
 * 3. Measures BASELINE Recall@3 & MRR (with 95% bootstrap CIs) per language (en/mr/hi)
 *    against the Marathi/English-only eval_kb.
 * 4. Machine-translates 315 eval_kb pairs into Hindi (`language: "hi"`, `verified: false`),
 *    running automatic number, unit, and chemical-name fidelity checks.
 *    Saves to backend/data/hindi_qa_draft.json.
 * 5. Measures POST-EXPANSION Recall@3 & MRR (with 95% bootstrap CIs) per language.
 * 6. Writes raw results to results/phase1_hindi_eval.json and generates docs/data_and_hindi.md.
 */

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initEmbeddingEngine, generateEmbedding } from '../services/embeddingEngine.js';
import { initLLM, generateText, isLLMAvailable } from '../services/llmSynthesizer.js';
import { correctGrammarAndSpelling, expandQuery, tokenize } from '../services/nlp.js';
import { classifyTopic, cleanRecordText } from './preprocess_dataset.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RESULTS_DIR = path.join(ROOT_DIR, 'results');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const SEED = 42;
const TARGET_HINDI_PAIRS = 315;
const CATEGORIES = ['disease', 'pest', 'fertilizer', 'irrigation', 'pruning', 'growth_regulator', 'general'];

const CATEGORY_KEYWORDS = {
  disease: ['mildew', 'downy', 'powdery', 'rot', 'blight', 'fungus', 'bordeaux', 'mancozeb', 'sulfur', 'hexaconazole', 'भुरी', 'डाऊनी', 'करपा', 'सड', 'फफूंदी', 'झुलसा', 'सड़न'],
  pest: ['thrips', 'mealybug', 'mite', 'borer', 'beetle', 'pest', 'insect', 'spinosad', 'imidacloprid', 'थ्रिप्स', 'मिलीबग', 'थ्रीप्स', 'कीट', 'माइट', 'इल्ली'],
  fertilizer: ['fertilizer', 'npk', 'urea', 'potash', 'dose', 'basal', 'micronutrient', 'zinc', 'boron', 'खत', 'युरिया', 'पोटॅश', 'खाद', 'उर्वरक', 'नाइट्रोजन', 'पोटाश'],
  irrigation: ['water', 'drip', 'irrigation', 'moisture', 'schedule', 'सिंचन', 'पाणी', 'ठिबक', 'सिंचाई', 'पानी', 'ड्रिप'],
  pruning: ['pruning', 'april', 'october', 'cane', 'bud', 'dormex', 'छाटणी', 'खरड', 'काडी', 'छंटाई', 'कटाई', 'प्रूनिंग'],
  growth_regulator: ['ga3', 'gibberellic', 'cppu', 'dipping', 'berry', 'size', 'ppm', 'फुगवण', 'साईज', 'मणी', 'आकार', 'बेरी', 'जीए3'],
  general: ['grape', 'vineyard', 'soil', 'variety', 'द्राक्ष', 'बाग', 'अंगूर', 'बगीचा', 'मिट्टी'],
};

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

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function stripSourceTag(answer = '') {
  const sources = [];
  const cleaned = String(answer)
    .replace(/\[([^\]]{2,80})\]/g, (full, inner) => {
      if (/source|icar|nrcg|ref|mpkv|iiihr|http|book|manual/i.test(inner) || /^\d+$/.test(inner.trim())) {
        sources.push(inner.trim());
        return '';
      }
      return full;
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { cleaned, source: sources.length ? sources.join('; ') : null };
}

function cleanAndFilterKB(items) {
  let droppedEmpty = 0;
  let droppedTopicMismatch = 0;
  let sourceTagsStripped = 0;
  const cleaned = [];

  for (const item of items) {
    const q = cleanRecordText(item.question || '');
    const { cleaned: aNoSrc, source } = stripSourceTag(item.answer || '');
    const a = cleanRecordText(aNoSrc);
    if (source) sourceTagsStripped++;

    if (q.length < 6 || a.length < 10) {
      droppedEmpty++;
      continue;
    }

    const detectedTopic = classifyTopic(q, a);
    const labeled = item.category || 'general';
    // Drop only clear topic mismatches where both labeled & detected are specific and disagree
    if (labeled !== 'general' && detectedTopic !== 'general' && labeled !== detectedTopic) {
      droppedTopicMismatch++;
      continue;
    }

    cleaned.push({
      ...item,
      question: q,
      answer: a,
      source: source || item.source || null,
      category: labeled,
    });
  }

  return {
    cleaned,
    stats: {
      before: items.length,
      after: cleaned.length,
      droppedEmpty,
      droppedTopicMismatch,
      sourceTagsStripped,
    },
  };
}

function extractNumbers(text = '') {
  return (String(text).match(/\d+(?:\.\d+)?/g) || []).map((n) => String(parseFloat(n)));
}

function extractUnits(text = '') {
  const units = new Set();
  const re = /\b(ml\/l|g\/l|kg|ppm|%|gm|ml|liter|litre)\b/gi;
  let m;
  while ((m = re.exec(text)) !== null) units.add(m[1].toLowerCase());
  return [...units];
}

function extractChemTokens(text = '') {
  const chems = ['ga3', 'cppu', 'npk', 'mancozeb', 'sulfur', 'sulphur', 'hexaconazole', 'myclobutanil', 'carbendazim', 'imidacloprid', 'spinosad', 'buprofezin', 'bordeaux', 'dormex', 'm45', 'saaf', 'kavach'];
  const lower = String(text).toLowerCase();
  return chems.filter((c) => lower.includes(c));
}

function checkTranslationFidelity(srcAnswer, tgtAnswer) {
  const srcNums = extractNumbers(srcAnswer);
  const tgtNums = new Set(extractNumbers(tgtAnswer));
  const missingNums = srcNums.filter((n) => !tgtNums.has(n));

  const srcUnits = extractUnits(srcAnswer);
  const tgtLower = String(tgtAnswer).toLowerCase();
  const missingUnits = srcUnits.filter((u) => !tgtLower.includes(u) && !(u === 'ml/l' && /मि\.?ली|ml/.test(tgtLower)) && !(u === 'g/l' && /ग्राम|g/.test(tgtLower)));

  const srcChems = extractChemTokens(srcAnswer);
  const missingChems = srcChems.filter((c) => !tgtLower.includes(c));

  const passed = missingNums.length === 0 && missingUnits.length === 0 && missingChems.length === 0 && tgtAnswer.trim().length >= 10;
  return {
    passed,
    missingNums,
    missingUnits,
    missingChems,
  };
}

async function generateHindiGold(existingPath) {
  if (fs.existsSync(existingPath)) {
    const existing = JSON.parse(fs.readFileSync(existingPath, 'utf8'));
    if (existing.length >= 30) {
      console.log(`ℹ️ Using existing ${existing.length} Hindi gold queries from ${path.basename(existingPath)}`);
      return existing;
    }
  }
  if (!isLLMAvailable()) {
    throw new Error('LLM required to generate Hindi gold queries');
  }

  const allQuestions = [];
  for (const cat of CATEGORIES) {
    const prompt = `Generate 5 realistic, independent grape-farming questions in natural Hindi (Devanagari script) that farmers in Maharashtra/India ask about "${cat}".
Return ONLY a valid JSON array of 5 strings, e.g. ["प्रश्न 1?", "प्रश्न 2?", ...].`;
    const raw = await generateText(prompt);
    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error(`Failed to parse Hindi gold JSON for category ${cat}`);
    const list = JSON.parse(jsonMatch[0]);
    for (const q of list.slice(0, 5)) {
      allQuestions.push({
        question: String(q || '').trim(),
        category: cat,
        language: 'hi',
        verified: false,
      });
    }
  }
  fs.writeFileSync(existingPath, JSON.stringify(allQuestions, null, 2));
  console.log(`✅ Generated ${allQuestions.length} independent Hindi gold queries -> ${existingPath}`);
  return allQuestions;
}

async function translateBatchToHindi(items) {
  const payload = items.map((it, idx) => ({
    idx,
    question: it.question,
    answer: it.answer,
  }));

  const prompt = `Translate the following grape-farming Q&A pairs into natural Hindi (Devanagari script).
CRITICAL RULES:
1. Preserve EVERY number, percentage, and dosage EXACTLY (e.g. 1.5, 2, 10-15, 0:52:34).
2. Preserve standard chemical/unit tokens in English or bracketed form alongside Hindi (e.g. ml/L, g/L, ppm, GA3, CPPU, Mancozeb, Hexaconazole, Sulfur).
3. Return ONLY a JSON array of objects: [{ "idx": number, "question": "...", "answer": "..." }].

Input:
${JSON.stringify(payload)}`;

  const raw = await generateText(prompt);
  const match = raw.match(/\[[\s\S]*\]/);
  if (!match) throw new Error('Failed to parse Hindi translation JSON');
  return JSON.parse(match[0]);
}

function bootstrapCI(values, seed = SEED, B = 1000) {
  if (!values.length) return { mean: 0, ciLow: 0, ciHigh: 0, n: 0 };
  const rand = mulberry32(seed);
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const means = [];
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += values[Math.floor(rand() * n)];
    }
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  return {
    mean: Number(mean.toFixed(4)),
    ciLow: Number(means[Math.floor(0.025 * B)].toFixed(4)),
    ciHigh: Number(means[Math.floor(0.975 * B)].toFixed(4)),
    n,
  };
}

async function buildIndex(kbItems) {
  const indexed = [];
  for (let i = 0; i < kbItems.length; i++) {
    const it = kbItems[i];
    const vec = await generateEmbedding(`${it.question} ${it.answer}`);
    indexed.push({
      ...it,
      vec,
      tokens: new Set(tokenize(`${it.question} ${it.answer}`)),
    });
  }
  return indexed;
}

function searchIndex(queryVec, queryText, lang, indexed, topK = 3) {
  const qTokens = tokenize(queryText);
  const scored = indexed.map((doc) => {
    const cos = dot(queryVec, doc.vec);
    let lexHits = 0;
    for (const t of qTokens) {
      if (doc.tokens.has(t)) lexHits++;
    }
    const lex = qTokens.length ? lexHits / qTokens.length : 0;
    const langBonus = doc.language === lang ? 0.03 : 0;
    const score = 0.80 * cos + 0.20 * lex + langBonus;
    return { doc, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).map((s) => s.doc);
}

function isRelevantHit(queryItem, doc) {
  if (doc.category && queryItem.category && doc.category === queryItem.category) return true;
  const hay = `${doc.question} ${doc.answer}`.toLowerCase();
  const kws = CATEGORY_KEYWORDS[queryItem.category || 'general'] || [];
  return kws.some((k) => hay.includes(k));
}

async function evaluateSplit(queriesByLang, indexed) {
  const perLang = {};
  for (const [lang, queries] of Object.entries(queriesByLang)) {
    const r3Hits = [];
    const mrrs = [];
    for (const q of queries) {
      const nlp = correctGrammarAndSpelling(q.question, lang);
      const expanded = expandQuery(nlp.corrected);
      const vec = await generateEmbedding(expanded);
      const top3 = searchIndex(vec, expanded, lang, indexed, 3);

      let rank = 0;
      for (let i = 0; i < top3.length; i++) {
        if (isRelevantHit(q, top3[i])) {
          rank = i + 1;
          break;
        }
      }
      r3Hits.push(rank > 0 ? 1 : 0);
      mrrs.push(rank > 0 ? 1 / rank : 0);
    }
    perLang[lang] = {
      recallAt3: bootstrapCI(r3Hits),
      mrr: bootstrapCI(mrrs),
    };
  }
  return perLang;
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  const splits = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, 'phase0_splits.json'), 'utf8'));
  const goldEnMr = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'backend/eval/gold_heldout.json'), 'utf8'));

  await initEmbeddingEngine();
  initLLM();

  // 1. Clean eval_kb
  const { cleaned: cleanedKb, stats: cleanStats } = cleanAndFilterKB(splits.eval_kb);
  console.log('🧹 KB Cleaning Stats:', cleanStats);

  // 2. Hindi gold questions
  const hindiGoldPath = path.join(ROOT_DIR, 'backend/eval/hindi_gold_draft.json');
  const hindiGold = await generateHindiGold(hindiGoldPath);

  const queriesByLang = {
    en: goldEnMr.filter((g) => g.language === 'en'),
    mr: goldEnMr.filter((g) => g.language === 'mr'),
    hi: hindiGold,
  };

  // 3. Baseline index & eval (MR + EN only)
  console.log('⏳ Building BASELINE index (MR + EN eval_kb)...');
  const baselineIndex = await buildIndex(cleanedKb);
  const baselineMetrics = await evaluateSplit(queriesByLang, baselineIndex);
  console.log('📊 Baseline metrics:', JSON.stringify(baselineMetrics, null, 2));

  // 4. Machine-translate 315 Hindi pairs (or load existing draft)
  const hindiKbPath = path.join(ROOT_DIR, 'backend/data/hindi_qa_draft.json');
  let hindiPairs = [];
  if (fs.existsSync(hindiKbPath)) {
    const existing = JSON.parse(fs.readFileSync(hindiKbPath, 'utf8'));
    if (existing.length >= 300) {
      console.log(`ℹ️ Using existing ${existing.length} Hindi KB pairs from hindi_qa_draft.json`);
      hindiPairs = existing;
    }
  }

  if (hindiPairs.length < 305) {
    const existingSet = new Set(hindiPairs.map((h) => h.sourceQuestion).filter(Boolean));
    console.log(`⏳ Translating additional pairs to reach 315+ Hindi Q&A pairs (currently ${hindiPairs.length})...`);
    // Balanced sampling across categories
    const selected = [];
    const perCat = Math.ceil(400 / CATEGORIES.length);
    for (const cat of CATEGORIES) {
      const pool = cleanedKb.filter((r) => r.category === cat && !existingSet.has(r.question));
      selected.push(...pool.slice(0, perCat));
    }
    const needed = Math.max(0, 325 - hindiPairs.length);
    const toTranslate = selected.slice(0, needed);

    const BATCH = 6;
    for (let i = 0; i < toTranslate.length; i += BATCH) {
      const slice = toTranslate.slice(i, i + BATCH);
      try {
        const translated = await translateBatchToHindi(slice);
        for (const tr of translated) {
          const orig = slice[tr.idx];
          if (!orig) continue;
          const fidelity = checkTranslationFidelity(orig.answer, tr.answer || '');
          hindiPairs.push({
            question: String(tr.question || '').trim(),
            answer: String(tr.answer || '').trim(),
            language: 'hi',
            category: orig.category,
            stage: orig.stage || null,
            variety: orig.variety || null,
            hasDose: orig.hasDose || false,
            source: orig.source || null,
            sourceLang: orig.language,
            sourceQuestion: orig.question,
            verified: false,
            autoCheckPassed: fidelity.passed,
            autoCheckDetails: fidelity.passed ? null : fidelity,
          });
        }
        if ((i / BATCH) % 5 === 0 || i + BATCH >= toTranslate.length) {
          fs.writeFileSync(hindiKbPath, JSON.stringify(hindiPairs, null, 2));
          console.log(`   ... total Hindi pairs: ${hindiPairs.length}`);
        }
      } catch (err) {
        console.warn(`⚠️ Batch ${i} translation error: ${err.message}`);
      }
    }
    fs.writeFileSync(hindiKbPath, JSON.stringify(hindiPairs, null, 2));
  }

  const passedHindi = hindiPairs.filter((h) => h.autoCheckPassed);
  const failedHindi = hindiPairs.filter((h) => !h.autoCheckPassed);
  console.log(`✅ Hindi pairs: ${hindiPairs.length} total | ${passedHindi.length} passed fidelity checks | ${failedHindi.length} flagged`);

  // 5. Post-expansion index & eval
  console.log('⏳ Building POST-EXPANSION index (cleaned eval_kb + verified-check Hindi pairs)...');
  const hindiIndexEntries = await buildIndex(passedHindi);
  const expandedIndex = [...baselineIndex, ...hindiIndexEntries];
  const expandedMetrics = await evaluateSplit(queriesByLang, expandedIndex);
  console.log('📊 Post-Expansion metrics:', JSON.stringify(expandedMetrics, null, 2));

  const results = {
    timestamp: new Date().toISOString(),
    cleanStats,
    hindiTranslation: {
      totalTranslated: hindiPairs.length,
      autoCheckPassed: passedHindi.length,
      autoCheckFailed: failedHindi.length,
      allMarkedVerifiedFalse: hindiPairs.every((h) => h.verified === false),
    },
    goldCounts: {
      en: queriesByLang.en.length,
      mr: queriesByLang.mr.length,
      hi: queriesByLang.hi.length,
    },
    baseline: baselineMetrics,
    postExpansion: expandedMetrics,
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase1_hindi_eval.json'), JSON.stringify(results, null, 2));

  const fmtCI = (m) => `${(m.mean * 100).toFixed(1)}% [${(m.ciLow * 100).toFixed(1)}%, ${(m.ciHigh * 100).toFixed(1)}%]`;
  const md = `# Phase 1 — KB Cleaning & Hindi Expansion Evaluation

*Auto-generated from \`results/phase1_hindi_eval.json\` on ${results.timestamp}.*

## 1. KB Hygiene (\`eval_kb\`)
| Metric | Count |
|---|---:|
| Rows before cleaning | ${cleanStats.before} |
| Dropped (empty / short) | ${cleanStats.droppedEmpty} |
| Dropped (topic mismatch) | ${cleanStats.droppedTopicMismatch} |
| \`[source]\` tags stripped into \`source\` | ${cleanStats.sourceTagsStripped} |
| Rows after cleaning | ${cleanStats.after} |

## 2. Hindi Translation & Fidelity Checks
- **Translated pairs:** ${results.hindiTranslation.totalTranslated} (\`backend/data/hindi_qa_draft.json\`, all \`verified: false\`)
- **Passed automatic number/unit/chemical checks:** ${results.hindiTranslation.autoCheckPassed}
- **Flagged for manual correction:** ${results.hindiTranslation.autoCheckFailed}
- **Independent Hindi gold questions:** ${results.goldCounts.hi} (\`backend/eval/hindi_gold_draft.json\`, \`verified: false\`)

## 3. Per-Language Retrieval (Recall@3 & MRR with 95% Bootstrap CI)
| Language (n) | Baseline Recall@3 | Post-Hindi Recall@3 | Baseline MRR | Post-Hindi MRR |
|---|---:|---:|---:|---:|
| English (${results.goldCounts.en}) | ${fmtCI(baselineMetrics.en.recallAt3)} | ${fmtCI(expandedMetrics.en.recallAt3)} | ${fmtCI(baselineMetrics.en.mrr)} | ${fmtCI(expandedMetrics.en.mrr)} |
| Marathi (${results.goldCounts.mr}) | ${fmtCI(baselineMetrics.mr.recallAt3)} | ${fmtCI(expandedMetrics.mr.recallAt3)} | ${fmtCI(baselineMetrics.mr.mrr)} | ${fmtCI(expandedMetrics.mr.mrr)} |
| Hindi (${results.goldCounts.hi}) | ${fmtCI(baselineMetrics.hi.recallAt3)} | ${fmtCI(expandedMetrics.hi.recallAt3)} | ${fmtCI(baselineMetrics.hi.mrr)} | ${fmtCI(expandedMetrics.hi.mrr)} |
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'data_and_hindi.md'), md);
  console.log('✅ Wrote results/phase1_hindi_eval.json and docs/data_and_hindi.md');
}

main().catch((err) => {
  console.error('❌ Phase 1 failed:', err);
  process.exit(1);
});
