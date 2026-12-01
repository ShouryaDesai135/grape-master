/**
 * visionPool.js — Worker Pool Manager for Vision Inference (T10)
 *
 * - Maintains 1-2 warm worker_threads for CLIP + TF.js CNN inference
 * - Passes file paths over IPC (zero buffer copying)
 * - Auto-respawns crashed workers and drains/rejects only their in-flight requests
 */

import { Worker } from 'worker_threads';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_FILE = path.join(__dirname, '../workers/visionWorker.js');

const DEFAULT_POOL_SIZE = Math.min(2, Math.max(1, parseInt(process.env.VISION_WORKERS || '2', 10)));

class VisionWorkerPool {
  constructor(size = DEFAULT_POOL_SIZE) {
    this.size = size;
    this.workers = [];
    this.queue = [];
    this.nextTaskId = 1;
    this.shuttingDown = false;
  }

  _spawnSlot(slotIndex) {
    const worker = new Worker(WORKER_FILE);
    const slot = {
      index: slotIndex,
      worker,
      busy: false,
      currentTask: null,
      ready: false,
    };

    worker.on('message', (msg) => {
      const task = slot.currentTask;
      if (!task || task.id !== msg.id) return;
      slot.currentTask = null;
      slot.busy = false;
      if (msg.ok) task.resolve(msg.result);
      else task.reject(new Error(msg.error || 'Vision worker failed'));
      this._dispatch();
    });

    worker.on('error', (err) => {
      this._handleCrash(slot, err);
    });

    worker.on('exit', (code) => {
      if (!this.shuttingDown && code !== 0) {
        this._handleCrash(slot, new Error(`Vision worker exited with code ${code}`));
      }
    });

    this.workers[slotIndex] = slot;
    return slot;
  }

  _handleCrash(slot, err) {
    const task = slot.currentTask;
    slot.currentTask = null;
    slot.busy = false;
    slot.ready = false;
    if (task) task.reject(err);

    if (!this.shuttingDown) {
      console.warn(`⚠️ Vision worker #${slot.index} crashed (${err.message}). Respawning...`);
      this._spawnSlot(slot.index);
      this._dispatch();
    }
  }

  async init() {
    if (this.workers.length === 0) {
      for (let i = 0; i < this.size; i++) this._spawnSlot(i);
    }
    // Warm up each slot concurrently
    await Promise.all(
      this.workers.map((slot, idx) =>
        this._runOnSlot(slot, { type: 'warmup' }).then((res) => {
          this.workers[idx].ready = true;
          return res;
        })
      )
    );
  }

  _runOnSlot(slot, payload) {
    return new Promise((resolve, reject) => {
      const id = this.nextTaskId++;
      slot.busy = true;
      slot.currentTask = { id, resolve, reject };
      slot.worker.postMessage({ id, ...payload });
    });
  }

  _dispatch() {
    if (this.queue.length === 0) return;
    const idle = this.workers.find((w) => w && !w.busy);
    if (!idle) return;
    const next = this.queue.shift();
    idle.busy = true;
    idle.currentTask = next;
    idle.worker.postMessage({ id: next.id, ...next.payload });
  }

  analyzeImage(imagePath) {
    if (this.workers.length === 0) {
      for (let i = 0; i < this.size; i++) this._spawnSlot(i);
    }
    return new Promise((resolve, reject) => {
      const id = this.nextTaskId++;
      this.queue.push({ id, payload: { type: 'analyze', imagePath }, resolve, reject });
      this._dispatch();
    });
  }

  async shutdown() {
    this.shuttingDown = true;
    await Promise.all(this.workers.map((w) => w?.worker?.terminate()));
    this.workers = [];
  }
}

let sharedPool = null;

export function getVisionPool() {
  if (!sharedPool) sharedPool = new VisionWorkerPool();
  return sharedPool;
}

export { VisionWorkerPool };
