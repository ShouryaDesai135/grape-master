/**
 * visionWorker.js — Dedicated worker_threads runner for CLIP + 7-Class Leaf CNN
 *
 * Receives file paths (not raw image buffers) over IPC so the main Express
 * event loop never blocks on TensorFlow.js or CLIP inference.
 */

import { parentPort } from 'worker_threads';
import { initVisionEngine, analyzeImage, isVisionReady, isSubjectGateReady } from '../services/visionEngine.js';

let readyPromise = null;

async function ensureReady() {
  if (!readyPromise) {
    readyPromise = initVisionEngine();
  }
  await readyPromise;
}

parentPort.on('message', async (msg) => {
  const { id, type, imagePath } = msg || {};
  try {
    if (type === 'warmup') {
      await ensureReady();
      parentPort.postMessage({
        id,
        ok: true,
        result: { visionReady: isVisionReady(), subjectGateReady: isSubjectGateReady() },
      });
      return;
    }

    if (type === 'analyze') {
      await ensureReady();
      const result = await analyzeImage(imagePath);
      parentPort.postMessage({ id, ok: true, result });
      return;
    }

    parentPort.postMessage({ id, ok: false, error: `Unknown worker message type: ${type}` });
  } catch (err) {
    parentPort.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
});
