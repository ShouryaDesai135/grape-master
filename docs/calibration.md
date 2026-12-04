# Phase C (T6) — Confidence Calibration & Threshold Analysis

*Auto-generated from `results/phase3_calibration.json` on 2026-12-04T12:53:59.691Z.*

> **Calibration Status:** **Routing-grade, not well calibrated.** REVERT / KEEP DEFAULT_CALIBRATION: refitting gave no statistically significant improvement (paired 95% CI includes 0). Confidence is routing-grade, not well calibrated.

## 1. Logistic Calibration Coefficients (`vectorStore.js`)
| Model | `bias` | `vec` | `coverage` | `margin` |
|---|---:|---:|---:|---:|
| Default (active) | -4.2 | 6 | 1.5 | 1 |
| Refitted on `dev` (n=221) | -1.8951 | 2.3621 | 1.9585 | -0.0947 |

## 2. Test Split Metrics (`n = 211`, 1,000-sample Bootstrap 95% CI, 10 equal-mass bins)
| Metric | Default [95% CI] | Refitted [95% CI] | Paired Diff (Refit − Default) [95% CI] |
|---|---:|---:|---:|
| Brier Score | 0.2423 [0.2203, 0.2658] | 0.2342 [0.22, 0.2497] | [-0.0219, 0.0045] |
| ECE (10 deciles) | 0.1286 [0.1037, 0.2101] | 0.1205 [0.0936, 0.2001] | [-0.0634, 0.0467] |

## 3. Reliability Table (Test Split, 10 Equal-Mass Bins)
| Decile Bin | Count | Mean Predicted | Empirical Accuracy |
|---|---:|---:|---:|
| `decile_1 (0.19-0.33)` | 21 | 27.4% | 14.3% |
| `decile_2 (0.33-0.41)` | 21 | 38.1% | 38.1% |
| `decile_3 (0.41-0.45)` | 21 | 43.4% | 61.9% |
| `decile_4 (0.45-0.48)` | 21 | 46.9% | 61.9% |
| `decile_5 (0.48-0.50)` | 21 | 49.4% | 66.7% |
| `decile_6 (0.50-0.53)` | 21 | 51.7% | 66.7% |
| `decile_7 (0.53-0.56)` | 21 | 54.6% | 57.1% |
| `decile_8 (0.56-0.60)` | 21 | 57.9% | 76.2% |
| `decile_9 (0.60-0.64)` | 21 | 62.2% | 47.6% |
| `decile_10 (0.64-0.81)` | 22 | 70.2% | 63.6% |

## 4. Coverage vs. Accuracy Curve (Default Coefficients)
### On `dev` (`n = 221`)
| Threshold `τ` | Coverage | Accuracy on Accepted |
|---|---:|---:|
| `0.50` | 46.2% (102/221) | 64.7% |
| `0.60` | 29.9% (66/221) | 71.2% |
| `0.70` | 14.0% (31/221) | 71.0% |
| `0.75` | 8.6% (19/221) | 68.4% |
| `0.80` | 4.1% (9/221) | 44.4% |
| `0.90` | 0.0% (0/221) | 0.0% |

### On `test` (`n = 211`)
| Threshold `τ` | Coverage | Accuracy on Accepted |
|---|---:|---:|
| `0.50` | 47.4% (100/211) | 65.0% |
| `0.60` | 27.0% (57/211) | 63.2% |
| `0.70` | 11.4% (24/211) | 54.2% |
| `0.75` | 8.1% (17/211) | 47.1% |
| `0.80` | 4.3% (9/211) | 44.4% |
| `0.90` | 0.0% (0/211) | 0.0% |

## 5. Image Fusion Weights & Rater Sheet
- **Heuristic notice:** Image fusion weights (0.45/0.35/0.20) are heuristic and uncalibrated pending a labelled 100-case image+text dataset.
- **2-Rater Agreement Sheet:** Exported 100 test items to `results/calibration_rater_sheet.csv` for independent scoring.
