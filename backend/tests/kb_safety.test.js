import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { FORBIDDEN_KB_FILES } from '../services/dataIngestion.js';
import { applyUnverifiedGuard, chunkIsUnverified, UNVERIFIED_NOTICE } from '../services/ragAdvisoryEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('T4: dataIngestion blocks hindi_qa_draft.json and placeholder_qa.json from production KB', () => {
  assert.ok(FORBIDDEN_KB_FILES.includes('hindi_qa_draft.json'));
  assert.ok(FORBIDDEN_KB_FILES.includes('placeholder_qa.json'));

  const ingestionSrc = fs.readFileSync(path.join(__dirname, '../services/dataIngestion.js'), 'utf8');
  assert.doesNotMatch(ingestionSrc, /readFileSync\([^)]*hindi_qa_draft\.json/);
  assert.doesNotMatch(ingestionSrc, /readFileSync\([^)]*placeholder_qa\.json/);
});

test('T4: unverified content attaches agronomist disclaimer and forces escalation on dose/quantity answers', () => {
  const unverifiedDoseChunk = {
    question: 'अंगूर में फफूंदी के लिए दवा?',
    answer: 'सल्फर 2 g/L पानी में मिलाकर छिड़काव करें।',
    verified: false,
  };
  assert.equal(chunkIsUnverified(unverifiedDoseChunk), true);

  const guarded = applyUnverifiedGuard({
    chunks: [unverifiedDoseChunk],
    intent: 'treatment',
    query: 'दवा की मात्रा कितनी है',
    finalConfidence: 0.91,
    threshold: 0.75,
  });

  assert.equal(guarded.safetyEscalation, true);
  assert.ok(guarded.finalConfidence < 0.75, 'Dose answer from unverified chunk must escalate');
  assert.equal(guarded.notice.hi, UNVERIFIED_NOTICE.hi);
  assert.equal(guarded.notice.en, UNVERIFIED_NOTICE.en);
  assert.equal(guarded.notice.mr, UNVERIFIED_NOTICE.mr);
});

test('T4: hindi_verified_qa.json contains only verified rows passing fidelity checks (288)', () => {
  const verifiedPath = path.join(__dirname, '../data/hindi_verified_qa.json');
  const rows = JSON.parse(fs.readFileSync(verifiedPath, 'utf8'));
  assert.equal(rows.length, 288);
  assert.ok(rows.every((r) => r.verified === true && r.language === 'hi'));
});
