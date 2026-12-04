# Grape Master — Vision & Advisory Model Card

## 1. Model Overview
- **Leaf Disease Classifier**: Custom 7-class Convolutional Neural Network (`grape-cnn-v1+clip-gate`) running via `onnxruntime-node` (`model/output/grape_master_cnn.onnx`, `25.5 ms` avg CNN / `108.5 ms` full pipeline, `20/20` top-1 parity with TF.js `model/output/tfjs_model/model.json`).
- **Subject Gate**: Zero-shot CLIP (`Xenova/clip-vit-base-patch32`) classifying uploaded images into `grape_leaf`, `grape_berries`, `insect_pest`, `soil`, or `other`.
- **Multilingual Embeddings**: `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (384-dim) over 1,425+ curated Maharashtra viticulture Q&A chunks.
- **Response Synthesis**: Provider-agnostic LLM synthesizer with automatic failover (`Gemini` ↔ `Groq`), timeout/retry protection, per-provider circuit breaker, and deterministic structured fallback.

## 2. Supported Leaf Classes
1. `bacterial_rot`
2. `black_rot`
3. `downy_mildew`
4. `esca`
5. `healthy`
6. `leaf_blight`
7. `powdery_mildew`

## 3. Quality & Safety Gates
- **Image Format & Dimensions**: Magic-byte validation via `sharp` (`>= 16x16px`, allowed: JPEG, PNG, WEBP, GIF, HEIF, TIFF, AVIF).
- **Blur & Exposure Gate**: Discrete 4-neighbor Laplacian variance (`BLUR_VARIANCE_MIN=35`) and mean brightness bounds (`[12, 248]`) reject blurry/dark/overexposed uploads before inference.
- **Fail-Closed Subject Gate**: If CLIP is unavailable or errors, `analyzeImage()` returns `{ unavailable: true, reason: 'subject_gate_unavailable' }` with no disease label; chat falls back to text-only guidance and queues for expert review. Non-crop images (`other` >= 0.50) are rejected; berries/pests/soil bypass the leaf-only CNN and route to expert triage + clarifying questions.
- **Bounded Queue & Backpressure**: Optional `VisionWorkerPool` (`USE_VISION_WORKER=true`) caps waiting jobs (`VISION_MAX_WAITING=4`) and returns HTTP `429 { error: 'busy', retryAfterSec }` on overflow; default runtime uses inline inference per T8 benchmark.
- **Uncertainty Calibration**: Predictions with top-1 probability `< 0.60`, top-1 minus top-2 margin `< 0.15`, or normalized Shannon entropy `> 0.78` are flagged as uncertain and routed to the expert review queue.

## 4. Privacy & Governance
- Uploaded images are stored privately outside public static routes and served only via authenticated `/api/images/:messageId` with EXIF/IPTC/XMP/ICC metadata stripped.
- Explicit farmer consent (`consent_given = 1`) is enforced before `/api/chat` processing.
- Farmers can export (`GET /api/auth/export`) or permanently erase (`DELETE /api/auth/account`) their data, and `scripts/retention.js` purges messages/images older than 180 days.
