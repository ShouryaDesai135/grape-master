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

export class VisionBusyError extends Error {
  constructor(retryAfterSec = 5) {
    super('busy');
    this.name = 'VisionBusyError';
    this.code = 'busy';
    this.retryAfterSec = retryAfterSec;
  }
}

class VisionWorkerPool {
  constructor(size = DEFAULT_POOL_SIZE, options = {}) {
    const opts = typeof size === 'object' ? size : { size, ...options };
    this.size = opts.size ?? DEFAULT_POOL_SIZE;
    this.maxWaiting = opts.maxWaiting ?? parseInt(process.env.VISION_MAX_WAITING || '4', 10);
    this.jobTimeoutMs = opts.jobTimeoutMs ?? parseInt(process.env.VISION_JOB_TIMEOUT_MS || '120000', 10);
    this.retryAfterSec = opts.retryAfterSec ?? 5;
    this.workerFactory = opts.workerFactory || (() => new Worker(WORKER_FILE));
    this.workers = [];
    this.queue = [];
    this.nextTaskId = 1;
    this.shuttingDown = false;
  }

  _spawnSlot(slotIndex) {
    const worker = this.workerFactory();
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
      this._clearTimeout(task);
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

  _armTimeout(slot, task) {
    if (!this.jobTimeoutMs || this.jobTimeoutMs <= 0) return;
    task.timer = setTimeout(() => {
      if (slot.currentTask !== task) return;
      slot.currentTask = null;
      slot.busy = false;
      task.reject(new Error('vision_timeout'));
      try { slot.worker.terminate(); } catch { /* worker already gone */ }
      if (!this.shuttingDown) {
        this._spawnSlot(slot.index);
        this._dispatch();
      }
    }, this.jobTimeoutMs);
  }

  _clearTimeout(task) {
    if (task?.timer) clearTimeout(task.timer);
  }

  _runOnSlot(slot, payload) {
    return new Promise((resolve, reject) => {
      const id = this.nextTaskId++;
      const task = { id, resolve, reject, payload };
      slot.busy = true;
      slot.currentTask = task;
      this._armTimeout(slot, task);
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
    this._armTimeout(idle, next);
    idle.worker.postMessage({ id: next.id, ...next.payload });
  }

  analyzeImage(imagePath) {
    if (this.workers.length === 0) {
      for (let i = 0; i < this.size; i++) this._spawnSlot(i);
    }
    if (this.queue.length >= this.maxWaiting) {
      return Promise.reject(new VisionBusyError(this.retryAfterSec));
    }
    return new Promise((resolve, reject) => {
      const id = this.nextTaskId++;
      const task = { id, payload: { type: 'analyze', imagePath }, resolve, reject };
      this.queue.push(task);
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
