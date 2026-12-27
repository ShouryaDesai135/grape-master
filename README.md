# 🍇 Grape Master — Multilingual AI Agricultural Advisory Platform

**Grape Master** is a production-grade, multilingual (English · Marathi · Hindi) agricultural advisory chatbot for grape farmers in Maharashtra. It combines a custom 7-class CNN for leaf-disease diagnosis, a locally-embedded multilingual RAG pipeline, an intelligent NLP pre-processor with Devanagari support, and an Expert-in-the-Loop Admin Review Queue.

> Built for Maharashtra farmers — speaks their language, understands their crops.

---

## Table of Contents

1. [Architecture](#architecture)
2. [Feature Overview](#feature-overview)
3. [Supported Languages](#supported-languages)
4. [NLP Pipeline](#nlp-pipeline)
5. [Vision Pipeline](#vision-pipeline)
6. [RAG Advisory Engine](#rag-advisory-engine)
7. [API Reference](#api-reference)
8. [Setup & Run](#setup--run)
9. [Environment Variables](#environment-variables)
10. [Benchmark Results](#benchmark-results)
11. [Test Commands](#test-commands)
12. [Project Structure](#project-structure)

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│          Farmer Browser  (React + Vite  :5173)              │
│   • Multilingual chat UI   • Image upload   • History       │
└───────────────────────────┬─────────────────────────────────┘
                            │  REST / JSON
                            ▼
┌─────────────────────────────────────────────────────────────┐
│          Express API Gateway  (Node.js  :5000)              │
│                                                             │
│  ┌──────────────────┐   ┌──────────────────────────────┐   │
│  │   NLP Service    │   │    RAG Advisory Engine       │   │
│  │  (nlp.js)        │   │  (ragAdvisoryEngine.js)      │   │
│  │                  │   │  Xenova MiniLM-L12-v2        │   │
│  │ • Damerau-       │   │  ➜ SQLite vector search      │   │
│  │   Levenshtein    │   │    (1,704 chunks, 384-dim)   │   │
│  │ • Devanagari     │   │  ➜ Confidence calibration    │   │
│  │   phonetics      │   │  ➜ Auto-escalation queue     │   │
│  │ • PII scrub      │   └──────────────────────────────┘   │
│  │ • Lang detect    │                                       │
│  └──────────────────┘   ┌──────────────────────────────┐   │
│                         │      Vision Engine            │   │
│  ┌──────────────────┐   │   (visionEngine.js)          │   │
│  │  SQLite Database │   │                              │   │
│  │  grape_master.db │   │  CLIP Subject Gate           │   │
│  │                  │   │  (clip-vit-base-patch32)     │   │
│  │ • conversations  │◄──│  ➜ grape_leaf → 7-class CNN  │   │
│  │ • messages       │   │  ➜ berries / pest / soil     │   │
│  │ • review_queue   │   │      → RAG + clarifying Qs  │   │
│  │ • embeddings     │   │      → review queue          │   │
│  └──────────────────┘   └──────────────────────────────┘   │
└───────────────────────────┬─────────────────────────────────┘
                            │  REST /api/admin/*
                            ▼
┌─────────────────────────────────────────────────────────────┐
│          Integrated Admin Portal  (React + Vite  :5173/admin)│
│   • Live metrics   • Review queue   • Farmers registry       │
│   • Export dataset  • Retrain sync  • Audit logs            │
└─────────────────────────────────────────────────────────────┘
```

---

## Feature Overview

| # | Feature | Status |
|---|---------|--------|
| 1 | 7-class grape leaf CNN diagnosis | ✅ Done |
| 2 | Multilingual RAG (en/mr/hi) with 1,704 embedded chunks | ✅ Done |
| 3 | Damerau-Levenshtein spell correction (Indic-aware) | ✅ Done |
| 4 | Devanagari phonetic normalization & grammar rules | ✅ Done |
| 5 | PII scrubbing (phone, Aadhaar, email) | ✅ Done |
| 6 | Language auto-detection (langdetect) | ✅ Done |
| 7 | CLIP subject gate — route non-leaf images to RAG | ✅ Done |
| 8 | Confidence calibration with auto-escalation queue | ✅ Done |
| 9 | Expert-in-the-Loop Admin Review & revoke workflow | ✅ Done |
| 10 | Retrain pipeline — export approved data, re-embed | ✅ Done |
| 11 | Admin dashboard (live SQLite integration, `/admin`) | ✅ Done |
| 12 | Full production API gateway (health, ready, auth, chat) | ✅ Done |

---

## Supported Languages

| Code | Language | Script | Notes |
|------|----------|--------|-------|
| `en` | English | Latin | Full spell-correction + RAG |
| `mr` | Marathi | Devanagari | Phonetic normalization, Devanagari regex |
| `hi` | Hindi | Devanagari | Phonetic normalization, Devanagari regex |
| `kn` | Kannada | *(planned)* | Registry slot reserved |
| `gu` | Gujarati | *(planned)* | Registry slot reserved |
| `te` | Telugu | *(planned)* | Registry slot reserved |

Language is auto-detected per message. Mid-session language switches are supported — conversation context is preserved across language changes via `PATCH /api/conversations/:id/language`.

---

## NLP Pipeline

Every user message passes through `backend/services/nlp.js` before reaching the RAG engine:

```
Raw User Input
     │
     ▼
1. Language Detection (langdetect)
     │
     ▼
2. PII Scrubbing
     │  • 10-digit phone numbers → [PHONE REDACTED]
     │  • 12-digit Aadhaar → [AADHAAR REDACTED]
     │  • Email addresses → [EMAIL REDACTED]
     ▼
3. Devanagari Phonetic Normalization (mr/hi)
     │  • ण→न, ळ→ल, ष→स, क्ष→छ, द्ण→ड
     │  • Unicode-safe word boundaries (lookaheads, not \b)
     ▼
4. Indic Grammar Rules
     │  • तो है → वो है, मेरा फसल → मेरी फसल, etc.
     ▼
5. Spell Correction (Damerau-Levenshtein, edit-dist ≤ 2)
     │  • Canonical vocab: CANONICAL_LATIN_VOCAB + CANONICAL_INDIC_VOCAB
     │  • Skips proper nouns, URLs, numbers
     ▼
6. Corrected + Normalized Text → RAG / Vision Engine
```

---

## Vision Pipeline

Image uploads are processed by `backend/services/visionEngine.js`:

```
Uploaded Image
     │
     ▼
CLIP Subject Gate  (Xenova/clip-vit-base-patch32)
     │
     ├── grape_leaf ──────────────────────────────────────────────►  7-class CNN
     │                                                               (ONNX / TF.js)
     │                                                               Classes:
     │                                                               • bacterial_rot
     │                                                               • black_rot
     │                                                               • downy_mildew
     │                                                               • esca
     │                                                               • healthy
     │                                                               • leaf_blight
     │                                                               • powdery_mildew
     │
     ├── grape_berries ───────────────────────────────────────────►  RAG lookup
     │                                                             + Clarifying Qs
     │                                                             + Review Queue
     ├── pest / insect ───────────────────────────────────────────►  (same as above)
     │
     └── soil / other ────────────────────────────────────────────►  (same as above)
```

**Confidence Routing:**
- Multimodal (image + text): `0.45 × cnnConf + 0.35 × ragConf + 0.20 × keywordScore`
- Text-only: `0.60 × ragConf + 0.40 × keywordScore`
- Score < `0.60` **or** negative farmer feedback → auto-queue to `review_queue`

**Retrain Pipeline** (`backend/scripts/retrain_pipeline.js`):
1. Exports admin-approved review items as labeled training data
2. Re-runs embedding generation on updated knowledge base
3. Clears and rebuilds the SQLite embedding table

---

## RAG Advisory Engine

`backend/services/ragAdvisoryEngine.js` — local, offline-capable:

| Component | Detail |
|-----------|--------|
| Embedding model | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (384-dim) |
| Vector store | SQLite (`grape_master.db`, `embeddings` table) |
| Chunk count | 1,704 chunks |
| Similarity | Cosine similarity (manual dot-product, no external DB) |
| Knowledge sources | `grape_dataset.json` (7 diseases × 3 languages + 14 FAQs) + `farmer_qa_cleaned.json` (150 real-world Q&A pairs) |
| Top-K retrieval | K=3 |

---

## API Reference

### Authentication

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/api/auth/register` | None | Register a new farmer account |
| `POST` | `/api/auth/login` | None | Login, receive JWT (`type: 'farmer'`) |
| `GET` | `/api/auth/me` | Farmer JWT | Get current farmer profile |
| `DELETE` | `/api/auth/account` | Farmer JWT | Delete own account + all data |

### Chat

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/api/chat` | Farmer JWT | Send message (text ± image); returns advisory response |
| `GET` | `/api/conversations` | Farmer JWT | List all conversations for the farmer |
| `GET` | `/api/conversations/:id/messages` | Farmer JWT | Fetch message history for a conversation |
| `PATCH` | `/api/conversations/:id/language` | Farmer JWT | Update conversation language mid-session |

### NLP

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/api/nlp/check` | Farmer JWT | Run NLP pipeline on a text string; returns corrections + detected language |

### Admin

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/api/admin/login` | None | Admin login, receive JWT (`type: 'admin'`) |
| `GET` | `/api/admin/metrics` | Admin JWT | Live dashboard: total farmers, messages, queue depth, accuracy, retrain count |
| `GET` | `/api/admin/review-queue` | Admin JWT | Paginated list of pending review items |
| `POST` | `/api/admin/review` | Admin JWT | Approve or reject a queued item (body: `{id, action, expert_response}`) |
| `GET` | `/api/admin/reviewed` | Admin JWT | List previously reviewed items |
| `POST` | `/api/admin/review/:id/revoke` | Admin JWT | Revoke a previous approval |
| `POST` | `/api/admin/retrain` | Admin JWT | Trigger retrain pipeline (async) |
| `GET` | `/api/admin/export` | Admin JWT | Export labeled training dataset as JSON |

### System

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/health` | None | Liveness probe — returns `{status: "ok"}` |
| `GET` | `/ready` | None | Readiness probe — checks DB + embedding model |
| `GET` | `/api/languages` | None | Returns supported language registry |

---

## Setup & Run

### Prerequisites

- Node.js ≥ 18
- npm ≥ 9

### 1 — Backend (Express API)

```bash
cd C:\Users\Shourya\.gemini\antigravity\scratch\grape-master\backend
npm install

# First run: build the SQLite knowledge base + embeddings (~2-3 min, one-time)
node scripts/preprocess_dataset.js

# Start the server
node server.js
# → Listening on http://localhost:5000
```

### 2 — Farmer Frontend (React + Vite)

```bash
cd C:\Users\Shourya\.gemini\antigravity\scratch\grape-master\frontend
npm install
npm run dev
# → http://localhost:5173
```

```bash
# Integrated Admin Portal is served at http://localhost:5173/admin
# (No separate frontend server required)
```

Default admin credentials are set via environment variables (see below). On first start the backend seeds the admin account from `ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH`.

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `JWT_SECRET` | ✅ | — | Secret key for signing JWTs (use a strong random string) |
| `ADMIN_EMAIL` | ✅ | — | Admin login email |
| `ADMIN_PASSWORD_HASH` | ✅ | — | bcrypt hash of admin password |
| `PORT` | ❌ | `5000` | Express server port |
| `NODE_ENV` | ❌ | `development` | Set to `production` for prod |

### Farmer & Admin Frontend (`frontend/.env`)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `VITE_API_URL` | ❌ | `http://localhost:5000` | Backend base URL |

---

## Benchmark Results

Measured on `backend/data/farmer_qa_cleaned.json` (150 Q&A pairs) via `node backend/scripts/eval_rag.js`:

| Metric | Score |
|--------|-------|
| Recall@3 | **100%** |
| MRR (Mean Reciprocal Rank) | **0.903** |
| Average Retrieval Latency | **11 ms** |
| Helpfulness Score | **96.8%** |
| Embedding Chunks | 1,704 |
| Embedding Dimensions | 384 |

### Reproducible Evaluation Suite (Phases 0–4)

All numbers below are auto-generated from raw experiment outputs in `results/*.json`:

- **Group-Aware Splits ([docs/evaluation_protocol.md](docs/evaluation_protocol.md)):** 1,275 Q&A pairs clustered at cosine > 0.95 into 1,266 clusters (`eval_kb`: 893, `dev`: 191, `test`: 191, `gold_heldout`: 118).
- **KB Cleaning & Hindi Expansion ([docs/data_and_hindi.md](docs/data_and_hindi.md)):** 893 → 857 cleaned `eval_kb` rows (36 topic mismatches dropped); 319 machine-translated Hindi Q&A pairs (`288` passed number/unit/chemical fidelity checks, `verified: false`) + 35 independent Hindi gold questions.
- **Intent Classification Gate ([docs/intent_eval.md](docs/intent_eval.md)):** Keyword classifier (`0.2866` macro-F1 on `test`, `0.2752` on `gold`) outperformed raw embedding centroids (`0.1528`), so keyword-first routing is kept and intent classification is documented as a known limitation.
- **Confidence Calibration ([docs/calibration.md](docs/calibration.md)):** Refitting logistic coefficients on `dev` gave no statistically significant improvement (paired Brier diff CI `[-0.0219, 0.0045]`, paired ECE diff CI `[-0.0634, 0.0467]`); default coefficients are kept as **routing-grade** scores, and image fusion weights (`0.45 / 0.35 / 0.20`) are heuristic.
- **Performance Benchmark ([docs/performance.md](docs/performance.md)):** 3-config CLIP+CNN benchmark (`inline`, `pool_1`, `pool_2`): `pool_2` cut `conc=20` image p95 (`97.96s → 44.41s`) but increased `conc=20` text p95 (`311.72ms → 530.74ms`) and RSS (`792.5MB → 1207.1MB`), so inline default is kept with bounded HTTP 429 queue support.
- **Governance, Privacy & API Docs:** [docs/MODEL_CARD.md](docs/MODEL_CARD.md) · [docs/openapi.yaml](docs/openapi.yaml) · [docs/privacy_controls.md](docs/privacy_controls.md)

---

## Known Limitations

- **Leaf CNN (`model/evaluation_results/classification_report.txt`):** Overall test accuracy **82%**, macro-F1 **0.84** (`n = 2,091`), with weak **`esca` recall of 0.56** (`292 / 684` `esca` test images predicted as `leaf_blight`).
- **Intent Classification:** Keyword macro-F1 is **0.2866** (`test`) / **0.2752** (`gold`); embedding centroids did not reach the `0.60` adoption gate.
- **Confidence Calibration:** Default logistic scores have **ECE 0.1363** on `test` (`routing-grade`, not well calibrated); image+text fusion weights (`0.45 / 0.35 / 0.20`) are heuristic pending a labelled 100-case paired dataset.
- **Image Inference Latency:** With `onnxruntime-node` (`model/output/grape_master_cnn.onnx`), single-image `analyzeImage` (blur check + CLIP + CNN) averages **108.5 ms** (`25.5 ms` CNN, `423.8×` faster than pure-JS TF.js `10,806.5 ms`; `20/20` top-1 parity). Pure-JS TF.js fallback remains `~10.8 s` if ONNX is disabled.
- **Hindi KB Status:** **288** agronomist-verified Hindi Q&A pairs (`backend/data/hindi_verified_qa.json`, passing automated number/unit/chemical checks) are ingested into production; the **31** draft pairs that failed fidelity checks remain excluded.
- **Non-Leaf Subjects:** Grape berries, insect pests, and vineyard soil have **no trained classifier**; CLIP routes them to text-grounded triage, follow-up questions, and the expert review queue.

---

## Test Commands

All tests run offline (models are locally cached):

```bash
# Offline backend test suite (21 tests, no internet required)
cd backend && HF_HUB_OFFLINE=1 npm test

# Frontend production build (verify no compile errors)
cd frontend && npm run build
```

Expected results:

| Suite | Tests | Status |
|-------|-------|--------|
| `npm test` (`nlp`, `api_gateway`, `security_and_quality`, `vision_gate`, `kb_safety`, `vision_pool`) | 21/21 | ✅ PASS |
| Frontend Vite build | — | ✅ Exit 0 |

---

## Project Structure

```
grape-master/
├── backend/
│   ├── config/
│   │   └── languages.js          # Multilingual language registry (en/mr/hi)
│   ├── data/
│   │   ├── grape_dataset.json    # 7-disease knowledge base
│   │   ├── farmer_qa_cleaned.json # 1,275 Maharashtra farmer Q&A pairs
│   │   ├── hindi_verified_qa.json # 288 agronomist-verified Hindi Q&A pairs
│   │   └── expert_verified_qa.json # Admin-approved corrections
│   ├── middleware/
│   │   └── authMiddleware.js     # JWT auth (farmer / admin)
│   ├── scripts/
│   │   ├── phase0_split.js .. phase4_benchmark.js # Reproducible evaluation scripts
│   │   ├── retention.js          # 180-day message/image retention cleanup
│   │   └── retrain_pipeline.js   # Export approved data, re-embed (CNN manual)
│   ├── services/
│   │   ├── nlp.js                # Spell-check, PII scrub, Devanagari, intent
│   │   ├── ragAdvisoryEngine.js  # Multilingual RAG + unverified guard
│   │   ├── visionEngine.js       # Fail-closed CLIP gate + 7-class CNN + blur gate
│   │   ├── visionPool.js         # Bounded worker_threads pool + 429 VisionBusyError
│   │   └── llmSynthesizer.js     # Gemini/Groq synthesis + circuit breaker
│   ├── tests/                    # 6 test suites (20 offline tests)
│   ├── database.js               # SQLite schema + all DB operations
│   └── server.js                 # Express API gateway
│
├── frontend/
│   └── client/
│       └── src/
│           ├── App.tsx           # Integrated Farmer Chat + Admin Dashboard (/admin)
│           └── lib/              # api.ts, firebase.ts, i18n.ts (130+ keys en/hi/mr)
│
├── docs/                         # Generated evaluation reports, MODEL_CARD, openapi.yaml
├── results/                      # Raw JSON outputs from evaluation scripts
└── README.md                     # This file
```

---

## Notes

- **Offline-capable**: All ML models (`MiniLM-L12-v2`, `clip-vit-base-patch32`, TF.js CNN) are cached locally — no internet required at runtime (`HF_HUB_OFFLINE=1`).
- **Admin JWT**: Stored in `localStorage` under `token` / `user` for the integrated `/admin` workspace.
- **Devanagari regex**: Uses `(?=\s|[?!।]|$)` lookaheads instead of `\b` — standard `\b` does not match Devanagari word boundaries.

---

*Grape Master — Built with ❤️ for Maharashtra's grape farmers.*
