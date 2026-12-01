# Phase 0 — Evaluation Protocol & Group-Aware Splits

*Auto-generated from `results/phase0_manifest.json` on 2026-12-01T07:24:04.413Z.*

## 1. Reproducibility & Environment
| Parameter | Value |
|---|---|
| Git Commit | `7de8d6b` |
| Seed | `42` |
| Near-Duplicate Threshold | Cosine > `0.95` |
| Embedding Model | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |
| Node.js | `v22.17.1` |
| OS / Arch | `win32 10.0.26200 (x64)` |
| CPU | 12th Gen Intel(R) Core(TM) i5-12500H (16 cores) |
| RAM | 15.7 GB |

## 2. Clustering & Leakage Prevention
- **Source Q&A Pairs:** 1275 (`backend/data/farmer_qa_cleaned.json`)
- **Connected-Component Clusters:** 1266 (6 multi-item clusters from 10 similarity edges > 0.95)
- **Guarantee:** Every near-duplicate cluster is assigned atomically to a single split.
- **Independent Test Set:** `backend/eval/gold_heldout.json` (118 questions) is kept completely separate.

## 3. Split Summary
| Split | Rows | Share | Languages |
|---|---:|---:|---|
| `eval_kb` | 893 | 70.04% | `{"mr":722,"en":171}` |
| `dev` | 191 | 14.98% | `{"mr":156,"en":35}` |
| `test` | 191 | 14.98% | `{"en":42,"mr":149}` |
| `gold_heldout` | 118 | — | `{"mr":91,"en":27}` |
