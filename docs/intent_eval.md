# Phase 2 — Intent Classification Evaluation (T12)

*Auto-generated from `results/phase2_intent_eval.json` on 2026-12-01T12:03:40.671Z.*

## 1. Setup & Leakage Prevention
- **Centroids built strictly from:** `eval_kb` split (up to 25 examples per class).
- **50-row category-mapping audit sample:** `results/phase2_category_audit_50.json`.

## 2. Test Split Results (`n = 191`)
| Classifier | Accuracy | Macro-F1 |
|---|---:|---:|
| Keyword (`classifyIntentByKeywords`) | 29.3% | 28.7% |
| Embedding Centroids (`eval_kb`) | 17.8% | 16.7% |

### Per-Class F1 (Test Split)
| Intent | Support | Keyword F1 | Embedding F1 |
|---|---:|---:|---:|
| `disease` | 30 | 35.4% | 10.3% |
| `pest` | 11 | 40.0% | 20.0% |
| `fertilizer` | 31 | 20.5% | 17.9% |
| `irrigation` | 50 | 17.5% | 32.0% |
| `pruning` | 10 | 40.0% | 14.6% |
| `growth_regulator` | 28 | 13.3% | 18.2% |
| `general` | 31 | 33.8% | 3.7% |

## 3. Independent `gold_heldout.json` Results (`n = 118`)
| Classifier | Accuracy | Macro-F1 |
|---|---:|---:|
| Keyword | 32.2% | 27.5% |
| Embedding Centroids | 18.6% | 16.4% |

## 4. Adoption Gate Decision
- **Macro-F1 delta on test:** `-0.1199`
- **Decision:** **KEEP keyword fallback (embedding did not beat keyword macro-F1 by > 0.02)**
