# Phase 3 — Confidence Calibration & Threshold Analysis (T15)

*Auto-generated from `results/phase3_calibration.json` on 2026-12-01T12:05:48.723Z.*

## 1. Logistic Calibration Coefficients (`vectorStore.js`)
| Model | `bias` | `vec` | `coverage` | `margin` |
|---|---:|---:|---:|---:|
| Default | -4.2 | 6 | 1.5 | 1 |
| Refitted on `dev` (n=221) | -1.8951 | 2.3621 | 1.9585 | -0.0947 |

## 2. Test Split Calibration Metrics (`n = 211`)
| Metric | Default Coefficients | Refitted Coefficients |
|---|---:|---:|
| Brier Score (lower is better) | 0.2423 | 0.2342 |
| ECE (10 bins, lower is better) | 0.1363 | 0.1333 |
| Base Top-3 Relevance Accuracy | 55.5% | 55.5% |

## 3. Reliability Table (Test Split, Refitted)
| Confidence Bin | Count | Mean Predicted | Empirical Accuracy |
|---|---:|---:|---:|
| `0.1-0.2` | 1 | 18.7% | 0.0% |
| `0.2-0.3` | 15 | 26.4% | 0.0% |
| `0.3-0.4` | 20 | 35.8% | 35.0% |
| `0.4-0.5` | 64 | 45.7% | 64.1% |
| `0.5-0.6` | 67 | 54.3% | 65.7% |
| `0.6-0.7` | 35 | 63.9% | 54.3% |
| `0.7-0.8` | 8 | 73.8% | 62.5% |
| `0.8-0.9` | 1 | 81.0% | 100.0% |

## 4. Coverage vs. Accuracy Curve (Test Split, Refitted)
| Threshold | Coverage | Accuracy on Accepted |
|---|---:|---:|
| `0.50` | 52.6% (111/211) | 62.2% |
| `0.55` | 33.7% (71/211) | 63.4% |
| `0.60` | 20.8% (44/211) | 56.8% |
| `0.65` | 9.5% (20/211) | 65.0% |
| `0.70` | 4.3% (9/211) | 66.7% |
| `0.75` | 1.4% (3/211) | 66.7% |
| `0.80` | 0.5% (1/211) | 100.0% |
| `0.85` | 0.0% (0/211) | 0.0% |
| `0.90` | 0.0% (0/211) | 0.0% |

## 5. Image Fusion Weights & Rater Sheet
- **Heuristic notice:** Image fusion weights (0.45/0.35/0.20) are heuristic pending a 100-case paired image+text dataset.
- **2-Rater Agreement Sheet:** Exported 100 test items to `results/calibration_rater_sheet.csv` for independent scoring.
