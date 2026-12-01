# Phase 1 — KB Cleaning & Hindi Expansion Evaluation

*Auto-generated from `results/phase1_hindi_eval.json` on 2026-12-01T09:34:36.840Z.*

## 1. KB Hygiene (`eval_kb`)
| Metric | Count |
|---|---:|
| Rows before cleaning | 893 |
| Dropped (empty / short) | 0 |
| Dropped (topic mismatch) | 36 |
| `[source]` tags stripped into `source` | 0 |
| Rows after cleaning | 857 |

## 2. Hindi Translation & Fidelity Checks
- **Translated pairs:** 319 (`backend/data/hindi_qa_draft.json`, all `verified: false`)
- **Passed automatic number/unit/chemical checks:** 288
- **Flagged for manual correction:** 31
- **Independent Hindi gold questions:** 35 (`backend/eval/hindi_gold_draft.json`, `verified: false`)

## 3. Per-Language Retrieval (Recall@3 & MRR with 95% Bootstrap CI)
| Language (n) | Baseline Recall@3 | Post-Hindi Recall@3 | Baseline MRR | Post-Hindi MRR |
|---|---:|---:|---:|---:|
| English (27) | 59.3% [40.7%, 77.8%] | 51.8% [33.3%, 70.4%] | 45.1% [28.4%, 61.7%] | 42.6% [24.7%, 59.3%] |
| Marathi (91) | 59.3% [49.5%, 69.2%] | 59.3% [49.5%, 69.2%] | 48.4% [39.2%, 57.5%] | 49.3% [40.1%, 58.6%] |
| Hindi (35) | 57.1% [42.9%, 74.3%] | 54.3% [37.1%, 71.4%] | 49.0% [34.8%, 64.8%] | 47.6% [32.9%, 63.3%] |
