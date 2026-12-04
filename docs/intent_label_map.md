# Intent Label Mapping & 50-Row Audit (`T5`)

## 1. Category → Intent Mapping
The knowledge base (`backend/data/farmer_qa_cleaned.json`) stores 7 topic categories, while `backend/services/nlp.js` defines 8 runtime intents:

| KB `category` | Runtime Intent(s) in `nlp.js` | Evaluation Canonical Label |
|---|---|---|
| `disease` | `disease_diagnosis`, `treatment` | `disease` |
| `pest` | `pest` | `pest` |
| `fertilizer` | `fertilizer` | `fertilizer` |
| `irrigation` | `irrigation` | `irrigation` |
| `pruning` | `pruning` | `pruning` |
| `growth_regulator` | `growth_regulator` | `growth_regulator` |
| `general` | `general_query` | `general` |

## 2. 50-Row Sample Findings (`results/phase2_category_audit_50.json`)
- Many farmer questions are multi-intent in practice (e.g., asking about irrigation *and* fertilizer timing after pruning, or asking a brief follow-up without naming the disease).
- Because `farmer_qa_cleaned.json` assigns only a single coarse `category`, short queries without explicit disease/chemical keywords fall back to `general_query` in keyword matching and overlap across classes in embedding space.
- Per T5 gate: unless a classifier reaches macro-F1 ≥ 0.60 on `test`, intent classification is kept on keyword-first routing (`USE_EMBEDDING_INTENT` flag off by default) and documented as a **known limitation**.
