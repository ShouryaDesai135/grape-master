# Phase 4 — Performance & Worker Pool Benchmark (T10)

*Auto-generated from `results/phase4_performance.json` on 2026-12-01T12:44:05.325Z.*

- **Hardware:** 12th Gen Intel(R) Core(TM) i5-12500H (16 cores, 15.7 GB RAM)
- **Workload:** 70% text RAG / 30% image analysis (stubbed LLM), 3 runs per concurrency level
- **Pool config:** 2 warm `worker_threads` passing file paths over IPC

## Before (In-Process) vs. After (`worker_threads` Pool)
| Concurrency | Text p95 (Before) | Text p95 (After) | Image p95 (Before) | Image p95 (After) | Overall p50/p99 (Before) | Overall p50/p99 (After) | Peak RSS (After) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 29.19 ms | 28.38 ms | 13537.86 ms | 12500.36 ms | 23.43 / 13537.86 ms | 23.21 / 12500.36 ms | 593.5 MB |
| 5 | 45.11 ms | 51.82 ms | 41165.37 ms | 22394.2 ms | 38.79 / 41165.37 ms | 46.35 / 22394.2 ms | 570.8 MB |
| 10 | 124.7 ms | 156.08 ms | 80488.97 ms | 33795.64 ms | 112.06 / 80488.97 ms | 119.44 / 33795.64 ms | 581.4 MB |
| 20 | 261.02 ms | 247.76 ms | 163101.18 ms | 65459.93 ms | 235.53 / 163101.18 ms | 127.09 / 65459.93 ms | 605.2 MB |
