/**
 * phase4_benchmark.js — Phase 4: Before/After Worker-Pool Concurrency Benchmark (T10)
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * Benchmarks mixed workload (70% text chat / 30% image analysis) with stubbed LLM
 * across concurrency levels [1, 5, 10, 20], 3 runs each:
 *   - BEFORE: in-process `analyzeImage()` on main event loop
 *   - AFTER : 2-worker `VisionWorkerPool` (`worker_threads`, path passing)
 *
 * Reports p50 / p95 / p99, text-chat p95 while image requests are in flight,
 * and peak RSS RAM. Writes results/phase4_performance.json and docs/performance.md.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { initDatabase } from '../database.js';
import { initEmbeddingEngine, generateEmbedding } from '../services/embeddingEngine.js';
import { ingestPlaceholderData } from '../services/dataIngestion.js';
import { hybridSearch } from '../services/vectorStore.js';
import { initVisionEngine, analyzeImage } from '../services/visionEngine.js';
import { VisionWorkerPool } from '../services/visionPool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const RESULTS_DIR = path.join(ROOT_DIR, 'results');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

const CONCURRENCY_LEVELS = [1, 5, 10, 20];
const RUNS_PER_LEVEL = 3;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function summarizeLatencies(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return {
    count: s.length,
    p50Ms: percentile(s, 50),
    p95Ms: percentile(s, 95),
    p99Ms: percentile(s, 99),
  };
}

async function createSampleLeafPng(filePath) {
  const w = 224, h = 224;
  const buf = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const checker = ((x >> 4) + (y >> 4)) % 2;
      buf[i] = checker ? 55 : 40;
      buf[i + 1] = checker ? 145 : 110;
      buf[i + 2] = checker ? 50 : 35;
    }
  }
  await sharp(buf, { raw: { width: w, height: h, channels: 3 } }).png().toFile(filePath);
}

async function runTextTask() {
  const t0 = performance.now();
  const vec = await generateEmbedding('powdery mildew white spots on grape leaves dose');
  hybridSearch(vec, { topK: 3, queryText: 'powdery mildew', language: 'en' });
  return performance.now() - t0;
}

async function runBenchmarkSuite(modeName, analyzeFn, sampleImagePath) {
  const byConcurrency = {};

  for (const conc of CONCURRENCY_LEVELS) {
    const textLatencies = [];
    const imageLatencies = [];
    const allLatencies = [];
    let errors = 0;
    let peakRssMb = 0;

    for (let run = 0; run < RUNS_PER_LEVEL; run++) {
      const totalReqs = Math.max(conc * 2, 10);
      const tasks = Array.from({ length: totalReqs }, (_, i) => (i % 10 < 3 ? 'image' : 'text'));
      let cursor = 0;

      const worker = async () => {
        while (true) {
          const idx = cursor++;
          if (idx >= tasks.length) break;
          const kind = tasks[idx];
          const t0 = performance.now();
          try {
            if (kind === 'image') {
              await analyzeFn(sampleImagePath);
              const dt = performance.now() - t0;
              imageLatencies.push(dt);
              allLatencies.push(dt);
            } else {
              const dt = await runTextTask();
              textLatencies.push(dt);
              allLatencies.push(dt);
            }
          } catch {
            errors++;
          }
          const rssMb = process.memoryUsage().rss / (1024 * 1024);
          if (rssMb > peakRssMb) peakRssMb = rssMb;
        }
      };

      await Promise.all(Array.from({ length: conc }, () => worker()));
    }

    byConcurrency[conc] = {
      concurrency: conc,
      runs: RUNS_PER_LEVEL,
      errors,
      peakRssMb: Number(peakRssMb.toFixed(1)),
      text: summarizeLatencies(textLatencies),
      image: summarizeLatencies(imageLatencies),
      overall: summarizeLatencies(allLatencies),
    };
    console.log(
      `   [${modeName}] conc=${conc}: text p95=${byConcurrency[conc].text.p95Ms}ms | ` +
      `img p95=${byConcurrency[conc].image.p95Ms}ms | peakRSS=${byConcurrency[conc].peakRssMb}MB`
    );
  }

  return byConcurrency;
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });

  initDatabase();
  await initEmbeddingEngine();
  await ingestPlaceholderData();

  const sampleImg = path.join(os.tmpdir(), `gm_bench_leaf_${Date.now()}.png`);
  await createSampleLeafPng(sampleImg);

  console.log('⏳ Warming up IN-PROCESS vision engine (BEFORE)...');
  await initVisionEngine();
  const before = await runBenchmarkSuite('BEFORE(in-process)', (p) => analyzeImage(p), sampleImg);

  console.log('⏳ Warming up 2-WORKER vision pool (AFTER)...');
  const pool = new VisionWorkerPool(2);
  await pool.init();
  const after = await runBenchmarkSuite('AFTER(worker_pool)', (p) => pool.analyzeImage(p), sampleImg);
  await pool.shutdown();

  try { fs.unlinkSync(sampleImg); } catch { /* ignore */ }

  const results = {
    timestamp: new Date().toISOString(),
    hardware: {
      cpu: os.cpus()[0]?.model || 'unknown',
      cores: os.cpus().length,
      ramGB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
    },
    workload: '70% text RAG / 30% image analysis (stubbed LLM), 3 runs per concurrency level',
    before,
    after,
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase4_performance.json'), JSON.stringify(results, null, 2));

  const rows = CONCURRENCY_LEVELS.map((c) => {
    const b = before[c];
    const a = after[c];
    return `| ${c} | ${b.text.p95Ms} ms | ${a.text.p95Ms} ms | ${b.image.p95Ms} ms | ${a.image.p95Ms} ms | ${b.overall.p50Ms} / ${b.overall.p99Ms} ms | ${a.overall.p50Ms} / ${a.overall.p99Ms} ms | ${a.peakRssMb} MB |`;
  }).join('\n');

  const md = `# Phase 4 — Performance & Worker Pool Benchmark (T10)

*Auto-generated from \`results/phase4_performance.json\` on ${results.timestamp}.*

- **Hardware:** ${results.hardware.cpu} (${results.hardware.cores} cores, ${results.hardware.ramGB} GB RAM)
- **Workload:** ${results.workload}
- **Pool config:** 2 warm \`worker_threads\` passing file paths over IPC

## Before (In-Process) vs. After (\`worker_threads\` Pool)
| Concurrency | Text p95 (Before) | Text p95 (After) | Image p95 (Before) | Image p95 (After) | Overall p50/p99 (Before) | Overall p50/p99 (After) | Peak RSS (After) |
|---:|---:|---:|---:|---:|---:|---:|---:|
${rows}
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'performance.md'), md);
  console.log('✅ Wrote results/phase4_performance.json and docs/performance.md');
}

main().catch((err) => {
  console.error('❌ Phase 4 failed:', err);
  process.exit(1);
});
