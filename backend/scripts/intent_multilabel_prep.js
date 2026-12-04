/**
 * intent_multilabel_prep.js — Export a 300-row multi-label intent review sheet
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Samples balanced rows from `eval_kb` (150), `test` (100), and `gold_heldout` +
 * `hindi_gold_verified` (50) into `results/intent_multilabel_sheet.csv`.
 *
 * Columns:
 *   id, split, language, original_category, question,
 *   suggested_intents (pipe-separated draft), verified_intents (blank for human), notes
 *
 * Optional `--llm` flag (with GEMINI_API_KEY / GROQ_API_KEY) drafts suggested_intents via LLM;
 * default offline mode uses multi-label keyword hits + original_category.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { normalizeText } from '../services/nlp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(ROOT_DIR, 'backend/.env') });

const SPLITS_PATH = path.join(ROOT_DIR, 'results/phase0_splits.json');
const EN_MR_GOLD_PATH = path.join(ROOT_DIR, 'backend/eval/gold_heldout.json');
const HI_GOLD_PATH = path.join(ROOT_DIR, 'backend/eval/hindi_gold_verified.json');
const OUT_CSV = path.join(ROOT_DIR, 'results/intent_multilabel_sheet.csv');

const VALID_INTENTS = ['disease', 'pest', 'fertilizer', 'irrigation', 'pruning', 'growth_regulator', 'general'];

const MULTI_KEYWORDS = {
  disease: ['disease', 'mildew', 'powdery', 'downy', 'black rot', 'anthracnose', 'blight', 'esca', 'bacterial', 'fungus', 'rot', 'spot', 'रोग', 'बुरशी', 'भुरी', 'केवडा', 'करपा', 'डाऊनी', 'फफूंदी', 'धब्बे'],
  pest: ['pest', 'insect', 'thrips', 'mealybug', 'mite', 'borer', 'jassid', 'caterpillar', 'beetle', 'कीड', 'थ्रिप्स', 'मिलीबग', 'कोळी', 'मावा', 'कीट', 'इल्ली'],
  fertilizer: ['fertilizer', 'npk', 'urea', 'potash', 'nitrogen', 'phosphorus', 'dap', 'micronutrient', 'basal', 'manure', 'zinc', 'boron', 'खत', 'युरिया', 'पोटाश', 'खाद', 'उर्वरक'],
  irrigation: ['water', 'irrigation', 'drip', 'moisture', 'watering', 'litres', 'पाणी', 'ठिबक', 'सिंचन', 'पानी', 'सिंचाई'],
  pruning: ['prune', 'pruning', 'canopy', 'shoot', 'bud', 'sprout', 'cane', 'october', 'april', 'छाटणी', 'खरड', 'गोडी', 'काडी', 'छंटाई'],
  growth_regulator: ['ga3', 'gibberellic', 'ccc', 'dormex', 'cppx', 'dipping', 'bunch', 'elongation', 'berry size', 'संजीवक', 'जीए', 'डिपिंग'],
};

function mulberry32(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleRows(arr, n, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(n, copy.length));
}

function suggestOffline(question, originalCategory) {
  const t = normalizeText(question || '').toLowerCase();
  const hits = new Set();
  for (const [intent, kws] of Object.entries(MULTI_KEYWORDS)) {
    if (kws.some((kw) => t.includes(kw))) hits.add(intent);
  }
  if (VALID_INTENTS.includes(originalCategory) && originalCategory !== 'general') {
    hits.add(originalCategory);
  }
  if (hits.size === 0) hits.add('general');
  return [...hits].join('|');
}

function csvCell(val) {
  const s = String(val ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main() {
  const useLlm = process.argv.includes('--llm');
  const splits = JSON.parse(fs.readFileSync(SPLITS_PATH, 'utf8'));
  const enMrGold = fs.existsSync(EN_MR_GOLD_PATH) ? JSON.parse(fs.readFileSync(EN_MR_GOLD_PATH, 'utf8')) : [];
  const hiGold = fs.existsSync(HI_GOLD_PATH) ? JSON.parse(fs.readFileSync(HI_GOLD_PATH, 'utf8')) : [];
  const rng = mulberry32(42);

  const evalKbRows = sampleRows(splits.eval_kb || [], 150, rng).map((r, i) => ({
    id: r.id ?? `eval_${i + 1}`,
    split: 'eval_kb',
    language: r.language || 'mr',
    original_category: r.category || 'general',
    question: r.question || '',
  }));

  const testRows = sampleRows(splits.test || [], 100, rng).map((r, i) => ({
    id: r.id ?? `test_${i + 1}`,
    split: 'test',
    language: r.language || 'mr',
    original_category: r.category || 'general',
    question: r.question || '',
  }));

  const goldPool = [
    ...enMrGold.map((r, i) => ({
      id: r.id ?? `gold_${i + 1}`,
      split: 'gold_heldout',
      language: r.language || 'mr',
      original_category: r.category || 'general',
      question: r.question || '',
    })),
    ...hiGold.map((r, i) => ({
      id: r.id ?? `hi_gold_${i + 1}`,
      split: 'gold_heldout',
      language: 'hi',
      original_category: r.category || 'general',
      question: r.question || '',
    })),
  ];
  const goldRows = sampleRows(goldPool, 50, rng);

  const allRows = [...evalKbRows, ...testRows, ...goldRows];

  let llmFn = null;
  if (useLlm) {
    const { initLLM, generateText, isLLMAvailable } = await import('../services/llmSynthesizer.js');
    initLLM();
    if (isLLMAvailable()) llmFn = generateText;
  }

  const lines = ['id,split,language,original_category,question,suggested_intents,verified_intents,notes'];
  const suggestedList = allRows.map((row) => suggestOffline(row.question, row.original_category));

  if (llmFn) {
    const BATCH = 25;
    for (let start = 0; start < allRows.length; start += BATCH) {
      const slice = allRows.slice(start, start + BATCH);
      const numbered = slice.map((r, idx) => `${idx + 1}. ${String(r.question).replace(/\s+/g, ' ').slice(0, 180)}`).join('\n');
      const prompt = `Tag each grape farming question with 1 to 3 applicable intents from [${VALID_INTENTS.join(', ')}]. Output ONLY one line per item formatted as "<num>: <intent1>|<intent2>" (no extra text).\n\n${numbered}\n\nTags:`;
      try {
        const raw = await llmFn(prompt);
        for (const line of raw.split(/\r?\n/)) {
          const m = line.match(/^\s*(\d+)\s*[:.-]\s*(.+)$/);
          if (!m) continue;
          const idx = Number(m[1]) - 1;
          if (idx < 0 || idx >= slice.length) continue;
          const parsed = m[2]
            .toLowerCase()
            .split(/[|,\s]+/)
            .filter((x) => VALID_INTENTS.includes(x));
          if (parsed.length) suggestedList[start + idx] = [...new Set(parsed)].join('|');
        }
        console.log(`Tagged batch ${start + 1}-${start + slice.length}/${allRows.length}`);
      } catch (err) {
        console.warn(`Batch ${start + 1}-${start + slice.length} kept offline draft: ${err.message}`);
      }
    }
  }

  for (let i = 0; i < allRows.length; i++) {
    const row = allRows[i];
    lines.push([
      csvCell(row.id),
      csvCell(row.split),
      csvCell(row.language),
      csvCell(row.original_category),
      csvCell(row.question),
      csvCell(suggestedList[i]),
      '',
      '',
    ].join(','));
  }

  fs.writeFileSync(OUT_CSV, '\uFEFF' + lines.join('\n'), 'utf8');
  console.log(`Wrote ${allRows.length} rows to ${OUT_CSV} (eval_kb=${evalKbRows.length}, test=${testRows.length}, gold_heldout=${goldRows.length}, llm=${Boolean(llmFn)})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
