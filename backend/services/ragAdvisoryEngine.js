/**
 * ragAdvisoryEngine.js — Complete RAG Orchestration
 * ═════════════════════════════════════════════════
 *
 * Pipeline:
 *  1. NLP: normalize -> language detection -> follow-up resolution -> glossary expansion
 *  2. Embed (multilingual) + intent classification
 *  3. Hybrid retrieval (BM25 + vectors, RRF) with farmer-context nudges
 *  4. Calibrated confidence (retrieval) fused with image certainty
 *  5. Safety rules (dose must be present for dosage questions)
 *  6. LLM synthesis grounded ONLY on retrieved chunks
 *
 * Two numbers are reported separately so the UI can explain them:
 *   imageConfidence  - calibrated CNN certainty (only when a photo was sent)
 *   ragConfidence    - probability that retrieved context answers the question
 * finalConfidence drives escalation to the expert review queue.
 */

import { generateEmbedding } from './embeddingEngine.js';
import { hybridSearch, retrievalConfidence } from './vectorStore.js';
import { synthesizeResponse, rewriteFollowUp } from './llmSynthesizer.js';
import { normalizeText, scrubPii, correctGrammarAndSpelling, expandQuery, detectLanguage, classifyIntent, tokenize } from './nlp.js';

const CONFIDENCE_THRESHOLD = parseFloat(process.env.CONFIDENCE_THRESHOLD || '0.60');
const WEIGHT_CNN = parseFloat(process.env.WEIGHT_CNN || '0.45');
const WEIGHT_RAG = parseFloat(process.env.WEIGHT_RAG || '0.35');
const WEIGHT_KEYWORD = parseFloat(process.env.WEIGHT_KEYWORD || '0.20');
const WEIGHT_TEXT_RAG = parseFloat(process.env.WEIGHT_TEXT_RAG || '0.80');
const WEIGHT_TEXT_KEYWORD = parseFloat(process.env.WEIGHT_TEXT_KEYWORD || '0.20');
const DOSE_INTENTS = new Set(['treatment', 'fertilizer', 'growth_regulator', 'pest']);
const DOSE_TEXT = /(\bdose\b|\bdosage\b|\bquantity\b|\bml\b|\blitre\b|\bliter\b|किती|कितना|मिली|प्रमाण)/i;

export const UNVERIFIED_NOTICE = {
  en: 'Not expert-verified. Consult an agronomist before you act on this.',
  hi: 'यह विशेषज्ञ-सत्यापित नहीं है। कार्रवाई से पहले कृषि विशेषज्ञ से पूछें।',
  mr: 'हे तज्ञ-पडताळलेले नाही. कृतीपूर्वी कृषी तज्ञाचा सल्ला घ्या.',
};

export function chunkIsUnverified(chunk) {
  if (!chunk) return false;
  if (chunk.verified === false) return true;
  if (chunk.meta && typeof chunk.meta === 'object' && chunk.meta.verified === false) return true;
  return false;
}

export function applyUnverifiedGuard({
  chunks = [],
  intent = '',
  query = '',
  finalConfidence,
  threshold = CONFIDENCE_THRESHOLD,
}) {
  const unverified = chunks.filter(chunkIsUnverified);
  if (!unverified.length) {
    return { finalConfidence, safetyEscalation: false, notice: null };
  }
  const dose = DOSE_INTENTS.has(intent)
    || DOSE_TEXT.test(query || '')
    || unverified.some((chunk) => DOSE_TEXT.test(`${chunk.question || ''} ${chunk.answer || ''}`));
  return {
    finalConfidence: dose ? Math.min(finalConfidence, threshold - 0.01) : finalConfidence,
    safetyEscalation: dose,
    notice: UNVERIFIED_NOTICE,
  };
}

/**
 * Rule-based follow-up resolution: very short messages ("what dose?", "organic option?")
 * inherit the topic of the last farmer turn. LLM rewrite is tried first when available.
 */
const STANDALONE_TOPIC = /(black\s*rot|downy|powdery|mildew|esca|blight|bacterial|bhuri|davni|kevda|karpa|भुरी|डाऊनी|केवडा|करपा|फफूंदी)/i;

async function resolveFollowUp(query, conversationContext) {
  if (!conversationContext.length) return query;
  const tokens = tokenize(query);
  if (tokens.length > 4 || STANDALONE_TOPIC.test(query)) return query;

  const llmRewrite = await rewriteFollowUp(query, conversationContext);
  if (llmRewrite) return llmRewrite;

  const lastFarmerTurn = [...conversationContext].reverse().find((t) => t.role === 'farmer' && t.canonical);
  return lastFarmerTurn ? `${lastFarmerTurn.canonical} ${query}` : query;
}

/**
 * @param {string} userQuery
 * @param {Array}  conversationContext previous turns in this session
 * @param {Object} cnnResult optional { prediction, confidence, alternatives }
 * @param {string} explicitLanguage UI language preference
 * @param {Object} farmerContext optional { variety, pruningType, stage, daysAfterPruning, region }
 */
export async function processRagQuery(userQuery, conversationContext = [], cnnResult = null, explicitLanguage = null, farmerContext = {}) {
  const startTime = Date.now();

  // 1. NLP: PII scrubbing -> spell/typo & grammar correction -> language detection
  const privacySafeQuery = scrubPii(normalizeText(userQuery || ''));
  const nlpCheck = correctGrammarAndSpelling(privacySafeQuery, explicitLanguage);
  const cleanQuery = nlpCheck.corrected;
  const detected = nlpCheck.detectedLanguage || detectLanguage(cleanQuery);

  // If the farmer typed in Devanagari (Marathi/Hindi) while UI dropdown was left on 'en',
  // respect the script of the farmer's actual query (PDF §2 Accurate Language Detection).
  let language = explicitLanguage || detected.language;
  if (detected.script === 'devanagari' && detected.confidence >= 0.60 && (!explicitLanguage || explicitLanguage === 'en')) {
    language = detected.language;
  }

  // 2. Effective query: resolve follow-ups, add leaf CNN disease (only when subject is a grape leaf!), expand glossary
  let effectiveQuery = cleanQuery.length ? await resolveFollowUp(cleanQuery, conversationContext) : '';
  const visionUnavailable = Boolean(cnnResult?.unavailable);
  const isLeafDiagnosis = !visionUnavailable && cnnResult?.prediction && (!cnnResult.subjectType || cnnResult.subjectType === 'grape_leaf') && !cnnResult.notLeaf;
  if (isLeafDiagnosis) {
    const diseaseName = String(cnnResult.prediction).replace(/_/g, ' ');
    effectiveQuery = effectiveQuery.length < 5
      ? `${diseaseName} symptoms treatment and prevention`
      : `${diseaseName} ${effectiveQuery}`;
  } else if (cnnResult?.subjectType && effectiveQuery.length < 5) {
    const defaultSubjectQueries = {
      grape_berries: 'grape berry bunch sizing cracking rot management',
      insect_pest: 'grape thrips mealybug flea beetle pest control',
      soil: 'grape vineyard soil management basal fertilizer irrigation',
    };
    effectiveQuery = defaultSubjectQueries[cnnResult.subjectType] || '';
  }
  effectiveQuery = expandQuery(effectiveQuery);

  // 3. Embed + intent
  const queryVector = effectiveQuery ? await generateEmbedding(effectiveQuery) : null;
  const intentResult = await classifyIntent(cleanQuery || effectiveQuery, queryVector);

  const coverageBaseQuery = isLeafDiagnosis
    ? `${String(cnnResult.prediction).replace(/_/g, ' ')} ${cleanQuery || ''}`.trim()
    : (cleanQuery || effectiveQuery);

  // 4. Hybrid retrieval
  let chunks = [];
  let features = { vec: 0, coverage: 0, margin: 0, bm25: 0 };
  if (queryVector) {
    ({ chunks, features } = hybridSearch(queryVector, {
      topK: 3,
      queryText: effectiveQuery,
      coverageQueryText: coverageBaseQuery,
      language,
      context: { variety: farmerContext.variety, stage: farmerContext.pruningType },
    }));
  }

  // 5. Confidence
  const rawRagConfidence = chunks.length ? retrievalConfidence(features) : 0;
  // Rare domain terms (e.g. "esca", "CPPU") can have low MiniLM cosine similarity despite an exact BM25 hit.
  const bm25Floor = (features.bm25 >= 0.80 && features.coverage >= 0.50)
    ? (0.55 * features.bm25 + 0.25 * features.coverage)
    : 0;
  const ragConfidence = Math.max(rawRagConfidence, bm25Floor);
  const keywordMatchScore = features.bm25 >= 0.80
    ? Math.max(features.coverage, 0.5 * features.coverage + 0.5 * features.bm25)
    : features.coverage;
  const imageConfidence = !visionUnavailable && cnnResult && cnnResult.confidence != null ? cnnResult.confidence : null;

  let finalConfidence = (WEIGHT_TEXT_RAG * ragConfidence) + (WEIGHT_TEXT_KEYWORD * keywordMatchScore);
  if (imageConfidence != null && !cnnResult?.notLeaf) {
    finalConfidence = (WEIGHT_CNN * imageConfidence) + (WEIGHT_RAG * ragConfidence) + (WEIGHT_KEYWORD * keywordMatchScore);
  }
  finalConfidence = Math.min(Math.max(finalConfidence, 0), 0.99);

  // 6. Safety: dosage-type questions need a number in the retrieved answer; non-leaf / triage photos always escalate
  let safetyEscalation = false;
  if (DOSE_INTENTS.has(intentResult.intent) && chunks.length && !/\d/.test(chunks[0].answer)) {
    finalConfidence = Math.min(finalConfidence, CONFIDENCE_THRESHOLD - 0.01);
    safetyEscalation = true;
  }
  if (cnnResult?.needsFollowUp || cnnResult?.notLeaf || visionUnavailable) {
    finalConfidence = Math.min(finalConfidence, CONFIDENCE_THRESHOLD - 0.05);
    safetyEscalation = true;
  }

  const unverifiedGuard = applyUnverifiedGuard({
    chunks,
    intent: intentResult.intent,
    query: `${cleanQuery || ''} ${effectiveQuery || ''}`,
    finalConfidence,
    threshold: CONFIDENCE_THRESHOLD,
  });
  finalConfidence = unverifiedGuard.finalConfidence;
  if (unverifiedGuard.safetyEscalation) safetyEscalation = true;

  const isFlagged = finalConfidence < CONFIDENCE_THRESHOLD || Boolean(unverifiedGuard.notice && unverifiedGuard.safetyEscalation);

  // 7. LLM synthesis (grounded, using grammar-corrected query for clarity)
  let answer = await synthesizeResponse(
    cleanQuery || userQuery || '',
    chunks,
    language,
    conversationContext,
    cnnResult,
    farmerContext
  );
  if (unverifiedGuard.notice) {
    answer = `${answer}\n\n${unverifiedGuard.notice[language] || unverifiedGuard.notice.en}`;
  }

  return {
    answer,
    language,
    languageDetected: detected.language,
    correctedQuery: cleanQuery,
    hasNlpChanges: nlpCheck.hasChanges,
    nlpCorrections: nlpCheck.corrections,
    ragConfidence,
    imageConfidence,
    finalConfidence,
    isFlagged,
    safetyEscalation,
    intent: intentResult.intent,
    intentMethod: intentResult.method,
    sources: chunks.map((c) => ({ id: c.id, source: c.source, category: c.category, similarity: Number(c.similarity.toFixed(3)) })),
    features,
    responseTimeMs: Date.now() - startTime,
  };
}
