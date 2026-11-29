/**
 * load_test.js — Zero-dependency concurrent HTTP load benchmark
 *
 * Usage:
 *   node scripts/load_test.js [baseUrl] [concurrency] [totalRequests]
 * Example:
 *   node scripts/load_test.js http://localhost:5000 10 100
 */

const baseUrl = process.argv[2] || 'http://localhost:5000';
const concurrency = Math.max(1, parseInt(process.argv[3] || '10', 10));
const totalRequests = Math.max(1, parseInt(process.argv[4] || '50', 10));

const latencies = [];
let completed = 0;
let errors = 0;
let nextIndex = 0;

async function worker() {
  while (true) {
    const idx = nextIndex++;
    if (idx >= totalRequests) break;
    const t0 = performance.now();
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (!res.ok) errors++;
      await res.arrayBuffer();
    } catch {
      errors++;
    } finally {
      latencies.push(performance.now() - t0);
      completed++;
    }
  }
}

const start = performance.now();
await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsedMs = performance.now() - start;

latencies.sort((a, b) => a - b);
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] || 0;

console.log(JSON.stringify({
  baseUrl,
  concurrency,
  completed,
  errors,
  rps: Number(((completed / elapsedMs) * 1000).toFixed(2)),
  p50Ms: Number(pct(50).toFixed(2)),
  p95Ms: Number(pct(95).toFixed(2)),
  p99Ms: Number(pct(99).toFixed(2)),
}, null, 2));

if (errors > 0) process.exit(1);
