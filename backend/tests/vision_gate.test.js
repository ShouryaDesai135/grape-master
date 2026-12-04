import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import {
  analyzeImage,
  classifyImageSubject,
  resolveDiagnosisGate,
  visionUnavailable,
  isSubjectGateReady,
} from '../services/visionEngine.js';
import { structuredFallback } from '../services/llmSynthesizer.js';
import { computeReadiness, productionConfigError } from '../server.js';

const DISEASE_KEYS = ['bacterial_rot', 'black_rot', 'downy_mildew', 'esca', 'healthy', 'leaf_blight', 'powdery_mildew'];

test('resolveDiagnosisGate refuses a disease label when CLIP is down, errors, or CNN is missing in production', () => {
  const down = resolveDiagnosisGate({ clipReady: false, cnnReady: true, allowMock: true, nodeEnv: 'production' });
  assert.deepEqual(down, { action: 'unavailable', reason: 'subject_gate_unavailable' });

  const errored = resolveDiagnosisGate({ clipReady: true, clipFailed: true, cnnReady: true, nodeEnv: 'development' });
  assert.equal(errored.reason, 'subject_gate_unavailable');

  const missingModel = resolveDiagnosisGate({ clipReady: true, cnnReady: false, allowMock: true, nodeEnv: 'production' });
  assert.equal(missingModel.reason, 'cnn_unavailable');
  assert.notEqual(missingModel.action, 'mock');

  const devMock = resolveDiagnosisGate({ clipReady: true, cnnReady: false, allowMock: true, nodeEnv: 'development' });
  assert.equal(devMock.action, 'mock');

  const payload = visionUnavailable('subject_gate_unavailable');
  assert.equal(payload.prediction, null);
  assert.equal(payload.predictionKey, null);
  assert.equal(DISEASE_KEYS.includes(payload.predictionKey), false);
});

test('analyzeImage returns subject_gate_unavailable and no disease label when CLIP is not loaded', async () => {
  assert.equal(isSubjectGateReady(), false);
  const file = path.join(os.tmpdir(), `gm-gate-${Date.now()}.jpg`);
  const width = 128;
  const height = 128;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const on = ((x >> 3) ^ (y >> 3)) & 1;
      const i = (y * width + x) * 3;
      raw[i] = on ? 30 : 210;
      raw[i + 1] = on ? 160 : 40;
      raw[i + 2] = on ? 40 : 50;
    }
  }
  await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg().toFile(file);
  try {
    const result = await analyzeImage(file);
    assert.equal(result.unavailable, true);
    assert.equal(result.reason, 'subject_gate_unavailable');
    assert.equal(result.prediction, null);
    assert.equal(result.predictionKey, null);
    assert.equal(DISEASE_KEYS.includes(String(result.prediction || '').toLowerCase().replace(/ /g, '_')), false);
    await assert.rejects(() => classifyImageSubject(file), /subject_gate_unavailable/);
  } finally {
    fs.unlinkSync(file);
  }
});

test('fallback text asks for a clearer photo and does not name a disease when the gate is unavailable', () => {
  const text = structuredFallback(
    [{ question: 'white spots', answer: 'Keep the canopy open.' }],
    visionUnavailable('subject_gate_unavailable'),
    'en'
  );
  assert.match(text, /image gate is unavailable/i);
  assert.doesNotMatch(text, /powdery|downy|esca|leaf blight|black rot|bacterial/i);
});

test('/ready is not ready in production until both CNN and CLIP are loaded', () => {
  const blocked = computeReadiness({
    nodeEnv: 'production',
    embeddingReady: true,
    chunksLoaded: 10,
    cnnReady: true,
    clipReady: false,
  });
  assert.equal(blocked.ready, false);

  const open = computeReadiness({
    nodeEnv: 'production',
    embeddingReady: true,
    chunksLoaded: 10,
    cnnReady: true,
    clipReady: true,
  });
  assert.equal(open.ready, true);

  const dev = computeReadiness({
    nodeEnv: 'development',
    embeddingReady: true,
    chunksLoaded: 10,
    cnnReady: false,
    clipReady: false,
  });
  assert.equal(dev.ready, true);
});

test('production startup guard rejects a short or default JWT secret', () => {
  assert.match(productionConfigError({ NODE_ENV: 'production', JWT_SECRET: 'short' }), /32 characters/);
  assert.match(productionConfigError({ NODE_ENV: 'production', JWT_SECRET: 'CHANGE_ME_IN_PRODUCTION' }), /32 characters|non-default/);
  assert.equal(productionConfigError({ NODE_ENV: 'production', JWT_SECRET: 'ci-test-jwt-secret-32-chars-minimum' }), null);
  assert.equal(productionConfigError({ NODE_ENV: 'test', JWT_SECRET: 'short' }), null);
});
