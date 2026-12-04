# Phase D (T8) — 3-Config Performance Benchmark (CLIP ON)

*Auto-generated from `results/phase4_performance.json` on 2026-12-04T13:36:51.721Z.*

- **CLIP Subject Gate:** **ON** (`Xenova/clip-vit-base-patch32` + 7-class TF.js CNN)
- **Hardware:** 12th Gen Intel(R) Core(TM) i5-12500H (16 cores, 15.7 GB RAM)
- **Workload:** 70% text RAG / 30% CLIP+CNN image analysis (stubbed LLM), 3 runs per concurrency level
- **Decision:** **KEEP bounded 429 queue; review inline vs pool tradeoff per T8 gate.**

## Inline vs. Pool(1) vs. Pool(2) (Mean ± Half-Range across 3 runs)
| Conc | Text p95 (Inline) | Text p95 (Pool 1) | Text p95 (Pool 2) | Image p95 (Inline) | Image p95 (Pool 1) | Image p95 (Pool 2) | 429 Rate (Pool 2) | Peak RSS (Pool 2) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 60.04±23.32 ms | 38.16±2.52 ms | 41.05±10.89 ms | 16861.42±152.97 ms | 17979.01±166.54 ms | 16473.4±307.73 ms | 0% | 1295.57 MB |
| 5 | 72.88±20.06 ms | 77.15±23.31 ms | 72.23±18.02 ms | 46940.09±2742.01 ms | 53812.7±787.9 ms | 33773.19±717.38 ms | 0% | 1201.96 MB |
| 10 | 150.49±63.58 ms | 234.59±21.51 ms | 225.93±35.1 ms | 47748.4±1692.31 ms | 53585.59±298.53 ms | 32827.48±347.93 ms | 0% | 1207.34 MB |
| 20 | 311.72±21.6 ms | 524.27±19.44 ms | 530.74±14.83 ms | 97958.14±373.93 ms | 87677.49±3001.91 ms | 44408.55±9290.01 ms | 0% | 1207.14 MB |

## Track 2 Update — Single-Image ONNX Runtime CNN (`results/track2_onnx_parity.json`)
Profiling showed pure-JS `@tensorflow/tfjs` took **10,806.5 ms** (`98.2%` of single-image latency), while `CLIP` took **144.3 ms** and `sharp` blur/validation took **68.2 ms**.
- **ONNX Runtime CNN (`model/output/grape_master_cnn.onnx`):** **25.5 ms** avg (**423.8× speedup**)
- **Full `analyzeImage` (blur + CLIP + ONNX CNN):** **108.5 ms** avg
- **Parity vs. TF.js (20 test images):** **20 / 20 (100%)** top-1 match, max probability diff `1.609e-6`
