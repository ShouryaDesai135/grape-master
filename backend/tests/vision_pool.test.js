import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { VisionWorkerPool, VisionBusyError } from '../services/visionPool.js';

function createMockWorker({ delayMs = 20, crashOnFirstAnalyze = false, hangForever = false } = {}) {
  let analyzeCalls = 0;
  return () => {
    const w = new EventEmitter();
    w.terminated = false;
    w.postMessage = (msg) => {
      if (msg.type === 'warmup') {
        setTimeout(() => w.emit('message', { id: msg.id, ok: true, result: { visionReady: true } }), 5);
        return;
      }
      analyzeCalls++;
      if (hangForever) return;
      if (crashOnFirstAnalyze && analyzeCalls === 1) {
        setTimeout(() => w.emit('exit', 1), 10);
        return;
      }
      setTimeout(() => {
        if (!w.terminated) {
          w.emit('message', { id: msg.id, ok: true, result: { subjectType: 'grape_leaf', prediction: 'Healthy' } });
        }
      }, delayMs);
    };
    w.terminate = async () => { w.terminated = true; };
    return w;
  };
}

test('T7: bounded queue rejects overflow with VisionBusyError (429)', async () => {
  const pool = new VisionWorkerPool({
    size: 1,
    maxWaiting: 2,
    jobTimeoutMs: 5000,
    retryAfterSec: 4,
    workerFactory: createMockWorker({ delayMs: 80 }),
  });

  // 1 running + 2 waiting = 3 accepted; 4th must reject with VisionBusyError
  const p1 = pool.analyzeImage('a.jpg');
  const p2 = pool.analyzeImage('b.jpg');
  const p3 = pool.analyzeImage('c.jpg');
  await assert.rejects(
    () => pool.analyzeImage('d.jpg'),
    (err) => err instanceof VisionBusyError && err.code === 'busy' && err.retryAfterSec === 4
  );

  await Promise.all([p1, p2, p3]);
  await pool.shutdown();
});

test('T7: per-job timeout rejects stuck job and respawns worker', async () => {
  let count = 0;
  const factory = () => {
    count++;
    return createMockWorker({ hangForever: count === 1, delayMs: 10 })();
  };
  const pool = new VisionWorkerPool({
    size: 1,
    maxWaiting: 2,
    jobTimeoutMs: 40,
    workerFactory: factory,
  });

  await assert.rejects(() => pool.analyzeImage('stuck.jpg'), /vision_timeout/);
  const recovered = await pool.analyzeImage('next.jpg');
  assert.equal(recovered.prediction, 'Healthy');
  await pool.shutdown();
});

test('T7: worker crash rejects in-flight task and respawns for next task', async () => {
  const pool = new VisionWorkerPool({
    size: 1,
    maxWaiting: 2,
    jobTimeoutMs: 1000,
    workerFactory: createMockWorker({ crashOnFirstAnalyze: true, delayMs: 15 }),
  });

  await assert.rejects(() => pool.analyzeImage('crash.jpg'), /exited with code 1/);
  const ok = await pool.analyzeImage('ok.jpg');
  assert.equal(ok.prediction, 'Healthy');
  await pool.shutdown();
});
