# Phase C (T5) — Intent Classification Evaluation

*Auto-generated from `results/phase2_intent_eval.json` on 2026-12-04T12:52:47.006Z.*

## 1. Setup & Leakage Prevention
- **Centroids:** Built strictly from `eval_kb` (up to 15 MR + 15 EN examples per class), with margin threshold `0.03` returning `general`.
- **Label Audit:** 50-row sample documented in `docs/intent_label_map.md`.

## 2. Test Split Results (`n = 191`, 1,000-sample Bootstrap 95% CI)
| Classifier | Accuracy | Macro-F1 [95% CI] |
|---|---:|---:|
| Keyword (`classifyIntentByKeywords`) | 29.3% | 28.7% [20.2%, 35.8%] |
| Centroid (with margin rule) | 23.0% | 15.3% [10.2%, 20.5%] |
| Keyword-first-then-Centroid | 33.0% | 31.2% [23.4%, 38.5%] |

### Per-Class F1 (Test Split)
| Intent | Support | Keyword F1 | Centroid F1 | Keyword+Centroid F1 |
|---|---:|---:|---:|---:|
| `disease` | 30 | 35.4% | 9.1% | 36.0% |
| `pest` | 11 | 40.0% | 11.8% | 33.3% |
| `fertilizer` | 31 | 20.5% | 19.5% | 31.1% |
| `irrigation` | 50 | 17.5% | 22.2% | 29.5% |
| `pruning` | 10 | 40.0% | 0.0% | 38.1% |
| `growth_regulator` | 28 | 13.3% | 10.8% | 12.1% |
| `general` | 31 | 33.8% | 33.5% | 38.3% |

## 3. Independent `gold_heldout.json` Results (`n = 118`)
| Classifier | Accuracy | Macro-F1 [95% CI] |
|---|---:|---:|
| Keyword | 32.2% | 27.5% [15.3%, 37.5%] |
| Centroid | 23.7% | 17.3% [9.4%, 24.2%] |
| Keyword-first-then-Centroid | 34.8% | 27.5% [16.6%, 35.6%] |

## 4. Adoption Gate Decision
- **Decision:** **KEEP keyword routing (centroid & hybrid did not reach macro-F1 >= 0.60); document intent classification as a known limitation.**
