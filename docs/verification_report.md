# Step 0 — Verification Report

**Verified Commit:** `0eaab94` (`main`)
**Baseline Tags Created & Pushed:**
- `baseline/pre-phase2` → `f62997c`
- `baseline/pre-phase3` → `249c537`
- `baseline/pre-phase4` → `6d8c681`

---

## 0.1 Repo State

- `git status --short`:
  ```text
   M backend/data/expert_verified_qa.json
   M model/output/retrain_manifest.json
  ```
  *(Modified during `api_gateway.test.js` retraining/review test execution.)*
- `git log --oneline -20` (top 10 shown):
  ```text
  0eaab94 docs(phase7): consolidate Phase 0-4 measured benchmark results and links in README
  a642e4d feat(phase4): add worker_threads vision pool, RawImage fix, and 1/5/10/20 concurrency benchmark
  6d8c681 feat(phase3): refit logistic confidence calibration on dev split and report ECE/Brier/reliability on test
  249c537 feat(phase2): evaluate keyword vs embedding intent on test split and enforce keyword-first gate
  f62997c feat(phase1): clean eval_kb, translate 319 Hindi Q&A pairs with fidelity checks, and report per-language Recall@3/MRR
  589e01d feat(phase0): add group-aware 70/15/15 evaluation split protocol and reproducible manifest
  7de8d6b feat(T15,T17,T20): configurable fusion weights, provisional triage wording, client-side image compression, and offline banner
  5e5fb38 docs(T21): add Vision & Advisory Model Card and OpenAPI 3.0 specification
  6161877 feat(T10,T11): add audit_logs table + GET /api/admin/audit-logs, strict input validation, and load_test.js benchmark
  e7a0cd7 feat(T09): add structured JSON request telemetry, X-Request-Id, and Prometheus /metrics endpoint
  ```

---

## 0.2 Re-Run Outputs (Offline)

### Backend Tests (`HF_HUB_OFFLINE=1 npm test` in `backend/`)
```text
> grape-master-backend@2.0.0 test
> node --test tests/nlp.test.js tests/api_gateway.test.js tests/security_and_quality.test.js

ok 1 - API Gateway Unit 4: /health, /ready, /api/languages, /api/nlp/check, Farmer Profile, Chat, Regional Analytics, Review Revoke & Account Erasure
ok 2 - Extensible regional language registry (PDF §2)
ok 3 - Token-level spell & typo correction (English, Hinglish, Marathi, Hindi)
ok 4 - Real-time grammatical error & typo normalization (English)
ok 5 - Chemical dosage unit normalization & chemical typo correction
ok 6 - Marathi & Hindi Devanagari spelling + grammar normalization
ok 7 - Romanized Marathi / Hinglish glossary expansion & language detection
ok 8 - PII scrubbing redacts phone numbers, emails, and 12-digit IDs (PDF §10)
ok 9 - Tokenization & intent keyword fallback across languages
ok 10 - T02/T03/T04 Offline Security, Privacy, Consent & Image Quality Suite

# tests 10
# pass 10
# fail 0
# duration_ms 4431.0801
```
- **Offline status:** Passed **10/10** with `HF_HUB_OFFLINE=1` using locally cached models.

### Frontend Build (`npm run build` in `frontend/`)
```text
vite v7.3.6 building client environment for production...
✓ 1652 modules transformed.
../dist/public/index.html                   0.80 kB │ gzip:   0.44 kB
../dist/public/assets/index-CEa0hB9e.css  131.36 kB │ gzip:  24.40 kB
../dist/public/assets/index-SUE65xXG.js   558.36 kB │ gzip: 178.45 kB
✓ built in 12.39s
```

### i18n Key Parity (`frontend/client/src/lib/i18n.ts`)
```text
{ en: 126, hi: 126, mr: 126, missHi: [], missMr: [] }
```

---

## 0.3 Claim-by-Claim Verification Against Raw Files

| Claim | Raw Source Checked | Observed Value | Verdict |
|---|---|---|---|
| 1,275 pairs → 1,266 clusters (`cosine > 0.95`); `eval_kb` 893 / `dev` 191 / `test` 191; `gold_heldout` 118 | `results/phase0_manifest.json` | `totalRows=1275, totalClusters=1266, eval_kb=893, dev=191, test=191, gold_heldout=118` | **MATCH** |
| Gold questions have zero overlap with `eval_kb`, `dev`, `test` | Recomputed via script on `results/phase0_splits.json` & `backend/eval/gold_heldout.json` | `goldInKb=0, goldInDev=0, goldInTest=0` | **MATCH** |
| `eval_kb` 893 → 857 after cleaning (36 topic mismatches dropped) | `results/phase1_hindi_eval.json` | `before=893, after=857, droppedTopicMismatch=36` | **MATCH** |
| 319 Hindi pairs; 288 passed checks; 31 failed; all `verified:false`; 35 Hindi gold questions | `backend/data/hindi_qa_draft.json`, `backend/eval/hindi_gold_draft.json` | `hiTotal=319, hiPassed=288, hiFailed=31, allVerifiedFalse=true, hiGoldCount=35` | **MATCH** |
| Keyword intent macro-F1 0.2866 (`test`), 0.2752 (`gold`); centroid 0.1667 / 0.1639 | `results/phase2_intent_eval.json` | `testKw=0.2866, testEmb=0.1667, goldKw=0.2752, goldEmb=0.1639` | **MATCH** |
| Calibration: Brier 0.2423 → 0.2342, ECE 0.1363 → 0.1333 (`test`) | `results/phase3_calibration.json` | `brierBefore=0.2423, brierAfter=0.2342, eceBefore=0.1363, eceAfter=0.1333` | **MATCH** |
| Worker pool: `conc=20` image p95 163.10 s → 65.46 s; text RAG p95 247.76 ms; peak RSS 605.2 MB | `results/phase4_performance.json` | `c20BeforeImgP95=163101.18, c20AfterImgP95=65459.93, c20AfterTextP95=247.76, c20AfterRss=605.2` | **MATCH** |

---

## 0.4 Undisclosed Checks

1. **Secrets in git history — OK (with tool note):**
   - `gitleaks` and `trufflehog` are not installed in this environment.
   - `git log --all --stat -- "backend/.env" "backend/firebase-service-account.json" "*service-account*.json"` returned **0 commits**.
   - `git log --all -G "AIzaSy|gsk_|-----BEGIN PRIVATE KEY-----"` matched only the literal placeholder `"AIzaSy_DEMO_KEY"` in `e939b38` / `4e05778` (`frontend/client/src/lib/firebase.ts:19`), which was later removed in `8fb231d`. No real API keys or private keys were found in git history.

2. **Hindi safety — OK:**
   - `backend/services/dataIngestion.js` does **not** import or ingest `backend/data/hindi_qa_draft.json` (`ingestsHindiDraft=false`). Neither the 288 unverified translations nor the 31 failed-fidelity pairs are in the production `qa_embeddings` SQLite table.

3. **Leakage check — OK:**
   - Script verified `hiSrcInDev=0`, `hiSrcInTest=0`, `hiSrcInGold=0`, and `hiGoldInKb=0`. All 319 Hindi draft items were translated strictly from `eval_kb`, and `phase2_intent_eval.js` / `phase3_calibration.js` fit centroids/logistic weights strictly on `eval_kb` / `dev`.

4. **Phase 4 baseline — OK (with CLIP note):**
   - `results/phase4_performance.json` contains both `before` (inline `analyzeImage()`) and `after` (2-worker `VisionWorkerPool`) on identical hardware (`12th Gen Intel i5-12500H`, `15.7 GB RAM`), including `text.p95Ms` while image requests are in flight.
   - *Note:* Benchmark ran with `ENABLE_CLIP_GATE=false` (measuring TF.js 7-class CNN + `sharp`) because `@xenova/transformers` bundles `sharp@0.32` (`libvips 8.14.5`) which collides on Windows with root `sharp@0.35.5` during CLIP `RawImage.resize()`.
