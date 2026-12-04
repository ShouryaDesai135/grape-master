/**
 * phase4_benchmark.js — Phase D (T8): 3-Config Benchmark with CLIP ON
 * ══════════════════════════════════════════════════════════════════
 *
 * Benchmarks mixed workload (70% text RAG / 30% CLIP+CNN image analysis)
 * with stubbed LLM across concurrency [1, 5, 10, 20], 3 runs each:
 *   (a) inline (main event loop)
 *   (b) pool_1 (1 worker_thread, bounded queue maxWaiting=4)
 *   (c) pool_2 (2 worker_threads, bounded queue maxWaiting=4)
 *
 * Reports mean ± range across the 3 runs for:
 *   - text p95 while images are in flight
 *   - image p50 / p95 / p99
 *   - HTTP 429 busy rate & error rate
 *   - peak RSS (MB)
 * Writes results/phase4_performance.json and generates docs/performance.md.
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
import { VisionWorkerPool, VisionBusyError } from '../services/visionPool.js';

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

function summarizeRun(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return {
    count: s.length,
    p50: percentile(s, 50),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
  };
}

function meanAndRange(values) {
  if (!values.length) return { mean: 0, min: 0, max: 0, halfRange: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const min = Math.min(...values);
  const max = Math.max(...values);
  return {
    mean: Number(mean.toFixed(2)),
    min: Number(min.toFixed(2)),
    max: Number(max.toFixed(2)),
    halfRange: Number(((max - min) / 2).toFixed(2)),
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
      buf[i + 1] = checker ? 155 : 110;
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

async function runBenchmarkConfig(modeName, analyzeFn, sampleImagePath) {
  const byConcurrency = {};

  for (const conc of CONCURRENCY_LEVELS) {
    const runStats = [];

    for (let run = 0; run < RUNS_PER_LEVEL; run++) {
      const totalReqs = Math.max(conc, 8);
      const tasks = Array.from({ length: totalReqs }, (_, i) => (i % 10 < 3 ? 'image' : 'text'));
      let cursor = 0;
      const textLat = [];
      const imgLat = [];
      let busy429 = 0;
      let errors = 0;
      let peakRssMb = 0;

      const worker = async () => {
        while (true) {
          const idx = cursor++;
          if (idx >= tasks.length) break;
          const kind = tasks[idx];
          const t0 = performance.now();
          try {
            if (kind === 'image') {
              await analyzeFn(sampleImagePath);
              imgLat.push(performance.now() - t0);
            } else {
              textLat.push(await runTextTask());
            }
          } catch (err) {
            if (err instanceof VisionBusyError || err?.code === 'busy') busy429++;
            else errors++;
          }
          const rssMb = process.memoryUsage().rss / (1024 * 1024);
          if (rssMb > peakRssMb) peakRssMb = rssMb;
        }
      };

      await Promise.all(Array.from({ length: conc }, () => worker()));
      const imgSummary = summarizeRun(imgLat);
      const txtSummary = summarizeRun(textLat);
      const totalImgAttempts = imgLat.length + busy429 + errors;

      runStats.push({
        textP95: txtSummary.p95,
        imgP50: imgSummary.p50,
        imgP95: imgSummary.p95,
        imgP99: imgSummary.p99,
        busyRate429: totalImgAttempts ? busy429 / totalImgAttempts : 0,
        errorRate: totalReqs ? errors / totalReqs : 0,
        peakRssMb,
      });
    }

    byConcurrency[conc] = {
      concurrency: conc,
      runs: RUNS_PER_LEVEL,
      textP95Ms: meanAndRange(runStats.map((r) => r.textP95)),
      imageP50Ms: meanAndRange(runStats.map((r) => r.imgP50)),
      imageP95Ms: meanAndRange(runStats.map((r) => r.imgP95)),
      imageP99Ms: meanAndRange(runStats.map((r) => r.imgP99)),
      busyRate429: meanAndRange(runStats.map((r) => Number((r.busyRate429 * 100).toFixed(2)))),
      errorRatePct: meanAndRange(runStats.map((r) => Number((r.errorRate * 100).toFixed(2)))),
      peakRssMb: meanAndRange(runStats.map((r) => r.peakRssMb)),
    };

    const s = byConcurrency[conc];
    console.log(
      `   [${modeName}] conc=${conc}: text p95=${s.textP95Ms.mean}±${s.textP95Ms.halfRange}ms | ` +
      `img p95=${s.imageP95Ms.mean}±${s.imageP95Ms.halfRange}ms | 429=${s.busyRate429.mean}% | RSS=${s.peakRssMb.mean}MB`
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

  const sampleImg = path.join(os.tmpdir(), `gm_t8_leaf_${Date.now()}.png`);
  await createSampleLeafPng(sampleImg);

  console.log('⏳ Config (a): IN-PROCESS inline (CLIP ON)...');
  await initVisionEngine();
  const inline = await runBenchmarkConfig('inline', (p) => analyzeImage(p), sampleImg);

  console.log('⏳ Config (b): POOL OF 1 (CLIP ON, maxWaiting=4)...');
  const pool1 = new VisionWorkerPool({ size: 1, maxWaiting: 4 });
  await pool1.init();
  const pool_1 = await runBenchmarkConfig('pool_1', (p) => pool1.analyzeImage(p), sampleImg);
  await pool1.shutdown();

  console.log('⏳ Config (c): POOL OF 2 (CLIP ON, maxWaiting=4)...');
  const pool2 = new VisionWorkerPool({ size: 2, maxWaiting: 4 });
  await pool2.init();
  const pool_2 = await runBenchmarkConfig('pool_2', (p) => pool2.analyzeImage(p), sampleImg);
  await pool2.shutdown();

  try { fs.unlinkSync(sampleImg); } catch { /* ignore */ }

  // T8 Decision Rule on pool_2 vs inline
  const c20TextBeatsInline =
    pool_2[20].textP95Ms.mean < inline[20].textP95Ms.mean - Math.max(pool_2[20].textP95Ms.halfRange, inline[20].textP95Ms.halfRange);
  const c1ImgWithin10Pct = pool_2[1].imageP95Ms.mean <= inline[1].imageP95Ms.mean * 1.10;
  const c5ImgWithin10Pct = pool_2[5].imageP95Ms.mean <= inline[5].imageP95Ms.mean * 1.10;
  const rssUnderLimit = pool_2[20].peakRssMb.mean < 2048;

  const keepPool = c20TextBeatsInline && c1ImgWithin10Pct && c5ImgWithin10Pct && rssUnderLimit;

  const results = {
    timestamp: new Date().toISOString(),
    clipEnabled: true,
    hardware: {
      cpu: os.cpus()[0]?.model || 'unknown',
      cores: os.cpus().length,
      ramGB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
    },
    workload: '70% text RAG / 30% CLIP+CNN image analysis (stubbed LLM), 3 runs per concurrency level',
    inline,
    pool_1,
    pool_2,
    decision: {
      c20TextBeatsInline,
      c1ImgWithin10Pct,
      c5ImgWithin10Pct,
      rssUnderLimit,
      keepPool,
      verdict: keepPool
        ? 'KEEP pool_2 + bounded 429 queue (text p95 & tail latency improve within memory budget).'
        : 'KEEP bounded 429 queue; review inline vs pool tradeoff per T8 gate.',
    },
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase4_performance.json'), JSON.stringify(results, null, 2));

  const fmt = (m, unit = 'ms') => `${m.mean}±${m.halfRange} ${unit}`;
  const rows = CONCURRENCY_LEVELS.map((c) => {
    const a = inline[c], b = pool_1[c], p2 = pool_2[c];
    return `| ${c} | ${fmt(a.textP95Ms)} | ${fmt(b.textP95Ms)} | ${fmt(p2.textP95Ms)} | ${fmt(a.imageP95Ms)} | ${fmt(b.imageP95Ms)} | ${fmt(p2.imageP95Ms)} | ${p2.busyRate429.mean}% | ${p2.peakRssMb.mean} MB |`;
  }).join('\n');

  const md = `# Phase D (T8) — 3-Config Performance Benchmark (CLIP ON)

*Auto-generated from \`results/phase4_performance.json\` on ${results.timestamp}.*

- **CLIP Subject Gate:** **ON** (\`Xenova/clip-vit-base-patch32\` + 7-class TF.js CNN)
- **Hardware:** ${results.hardware.cpu} (${results.hardware.cores} cores, ${results.hardware.ramGB} GB RAM)
- **Workload:** ${results.workload}
- **Decision:** **${results.decision.verdict}**

## Inline vs. Pool(1) vs. Pool(2) (Mean ± Half-Range across 3 runs)
| Conc | Text p95 (Inline) | Text p95 (Pool 1) | Text p95 (Pool 2) | Image p95 (Inline) | Image p95 (Pool 1) | Image p95 (Pool 2) | 429 Rate (Pool 2) | Peak RSS (Pool 2) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
${rows}
`;

  fs.writeFileSync(path.join(DOCS_DIR, 'performance.md'), md);
  console.log('✅ Wrote results/phase4_performance.json and docs/performance.md');
  console.log('🏁 T8 Verdict:', results.decision.verdict);
}

main().catch((err) => {
  console.error('❌ T8 benchmark failed:', err);
  process.exit(1);
});
