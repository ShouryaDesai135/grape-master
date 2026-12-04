# Phase A — Full Verification Report

**Verified HEAD:** `3f9789a` (`main`)
**Snapshot Created:** Tag `baseline/pre-final` & Branch `backup/pre-final` at `3f9789a` (both pushed to `origin`).
**Existing Baseline Tags:** `baseline/pre-phase2` (`f62997c`), `baseline/pre-phase3` (`249c537`), `baseline/pre-phase4` (`6d8c681`), `baseline/pre-final` (`3f9789a`).

---

## 1. Repo State

- `git log --oneline -20` (most recent 10):
  ```text
  3f9789a docs(step0): add Step 0 verification report and baseline tags
  0eaab94 docs(phase7): consolidate Phase 0-4 measured benchmark results and links in README
  a642e4d feat(phase4): add worker_threads vision pool, RawImage fix, and 1/5/10/20 concurrency benchmark
  6d8c681 feat(phase3): refit logistic confidence calibration on dev split and report ECE/Brier/reliability on test
  249c537 feat(phase2): evaluate keyword vs embedding intent on test split and enforce keyword-first gate
  f62997c feat(phase1): clean eval_kb, translate 319 Hindi Q&A pairs with fidelity checks, and report per-language Recall@3/MRR
  589e01d feat(phase0): add group-aware 70/15/15 evaluation split protocol and reproducible manifest
  7de8d6b feat(T15,T17,T20): configurable fusion weights, provisional triage wording, client-side image compression, and offline banner
  5e5fb38 docs(T21): add Vision & Advisory Model Card and OpenAPI 3.0 specification
  6161877 feat(T10,T11): add audit_logs table + GET /api/admin/audit-logs, strict input validation, and load_test.js benchmark
  ```
- `git status --short` (uncommitted working-tree edits present from prior work on T1/T4/T7):
  ```text
   M .github/workflows/ci.yml
   M backend/database.js
   M backend/package.json
   M backend/server.js
   M backend/services/dataIngestion.js
   M backend/services/llmSynthesizer.js
   M backend/services/ragAdvisoryEngine.js
   M backend/services/visionEngine.js
   M backend/services/visionPool.js
   ?? backend/tests/vision_gate.test.js
   ?? backend/tests/kb_safety.test.js
  ```

---

## 2. Regression-Suite Baseline Outputs (Offline)

- **Backend (`HF_HUB_OFFLINE=1 npm test` in `backend/`):** **15 / 15 passed** (`5.90s`, offline, covering `nlp.test.js`, `api_gateway.test.js`, `security_and_quality.test.js`, `vision_gate.test.js`, `kb_safety.test.js`).
- **Frontend (`npm run build` in `frontend/`):** **Exit 0** (`vite build`, `12.43s`, `1652 modules transformed`).
- **i18n parity (`frontend/client/src/lib/i18n.ts`):** `{ en: 126, hi: 126, mr: 126, missHi: [], missMr: [] }`.

---

## 3. Raw-File Number Verification

| Claim | Raw File | Observed | Verdict |
|---|---|---|---|
| 1,275 pairs → 1,266 clusters; `eval_kb` 893 / `dev` 191 / `test` 191 / `gold` 118, zero overlap | `results/phase0_manifest.json`, `results/phase0_splits.json`, `backend/eval/gold_heldout.json` | `totalRows=1275, totalClusters=1266, eval_kb=893, dev=191, test=191, gold=118`; `goldInKb=0, goldInDev=0, goldInTest=0` | **MATCH** |
| `eval_kb` 893 → 857 (36 dropped) | `results/phase1_hindi_eval.json` | `before=893, after=857, droppedTopicMismatch=36` | **MATCH** |
| 319 Hindi pairs (288 passed, 31 failed, all `verified:false`); 35 Hindi gold | `backend/data/hindi_qa_draft.json`, `backend/eval/hindi_gold_draft.json` | `hiTotal=319, hiPassed=288, hiFailed=31, allVerifiedFalse=true, hiGoldCount=35` | **MATCH** |
| Intent macro-F1: keyword 0.2866 (`test`), 0.2752 (`gold`); centroid 0.1667 / 0.1639 | `results/phase2_intent_eval.json` | `testKw=0.2866, goldKw=0.2752, testEmb=0.1667, goldEmb=0.1639` | **MATCH** |
| Calibration: Brier 0.2423 → 0.2342, ECE 0.1363 → 0.1333 (`test`) | `results/phase3_calibration.json` | `brierBefore=0.2423, brierAfter=0.2342, eceBefore=0.1363, eceAfter=0.1333` | **MATCH** |
| Worker pool (`conc=20`): image p95 163.10 s → 65.46 s; text p95 247.76 ms; peak RSS 605.2 MB | `results/phase4_performance.json` | `c20BeforeImgP95=163101.18, c20AfterImgP95=65459.93, c20AfterTextP95=247.76, c20AfterRss=605.2` | **MATCH** |

---

## 4. External Code-Review Claims

| Claim | Evidence | Verdict |
|---|---|---|
| `README.md` tree is stale (documents `frontend/src` and external Next.js admin) | `README.md:63,66,273,276,304,356,367,410` still reference `D:\Downloads\grape-master-admin` and `Next.js 16 :3000`. | **VERIFIED** *(fix in T9)* |
| `frontend/client/src/pages/Home.tsx` and `NotFound.tsx` are not imported | `pages/` contains `Home.tsx`, `NotFound.tsx`; `Select-String` in `App.tsx` returned 0 matches. | **VERIFIED** *(fix in T9)* |
| Most of `components/ui` is unused | `Total UI files: 53, Used: 2 -> button, card` (51 unused). | **VERIFIED** *(fix in T9)* |
| Admin header links to `http://localhost:3000` | `App.tsx:960, 981, 1509` link to `http://localhost:3000`. | **VERIFIED** *(fix in T9)* |
| `retrain_pipeline.js` references missing `model/train_cnn.py` | `backend/scripts/retrain_pipeline.js:9` references `model/train_cnn.py` (actual script is `model/train_model.py`). | **VERIFIED** *(fix in T9)* |
| Placeholder Q&A is still ingested by `dataIngestion.js` | Working-tree uncommitted edits in `backend/services/dataIngestion.js` added `FORBIDDEN_KB_FILES = ['hindi_qa_draft.json', 'placeholder_qa.json']`; on committed `3f9789a`, `placeholder_qa.json` was ingested. | **VERIFIED (on `3f9789a`) / ALREADY PATCHED IN WORKING TREE** |
| Image p95 is ~12.5 s at concurrency 1 | `results/phase4_performance.json`: `after['1'].image.p95Ms = 12500.36` ms. | **VERIFIED** |
| Retention default is 180 days | `backend/scripts/retention.js:16` & `backend/database.js:377`: `180` days. | **VERIFIED** |
| PRD PDF has no numbered item 8 | Did not re-extract the separate PRD PDF in this pass. | **NOT VERIFIED** |

---

## 5. Independent Checks

- **(a) CNN classification report & confusion matrix:** `model/evaluation_results/classification_report.txt` shows `accuracy = 0.82` (`2091` images), `macro avg f1-score = 0.84`, `esca recall = 0.56` (`support = 684`). `model/evaluation_results/confusion_matrix.png` shows **`292` of `684` `esca` test images predicted as `leaf_blight`**. → **VERIFIED**
- **(b) Fail-closed vision gate:** Working-tree uncommitted edits in `visionEngine.js`, `ragAdvisoryEngine.js`, and `tests/vision_gate.test.js` implement fail-closed `subject_gate_unavailable` (tested in tests 11–15, passing). On committed `3f9789a`, `visionEngine.js` fell back to leaf CNN if CLIP was unavailable. → **VERIFIED (needs clean commit/verification in T1)**
- **(c) `hindi_qa_draft.json` in production:** `dataIngestion.js` has `ingestsHindiDraft=false` and `FORBIDDEN_KB_FILES` includes `hindi_qa_draft.json`. → **VERIFIED**
- **(d) Secret scan:** `gitleaks` and `detect-secrets` are not installed (`CommandNotFoundException`). `git ls-files | Select-String "service-account|\.db|uploads/|\.env"` returned only `backend/.env.example`. `git log --all -G "AIzaSy|gsk_|-----BEGIN PRIVATE KEY-----"` matched only `"AIzaSy_DEMO_KEY"` in early commits `e939b38` / `4e05778` (removed in `8fb231d`). → **NOT VERIFIED by gitleaks/detect-secrets; OK via git-grep & ls-files**
