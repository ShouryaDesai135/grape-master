# Privacy & Security Controls Mapping

*This document maps each implemented privacy/security control to its exact code path and automated test. It describes technical controls only and does not constitute legal compliance certification.*

| Control | Technical Behaviour | Code Path | Automated Test |
|---|---|---|---|
| **Explicit Consent Gate** | `POST /api/chat` returns `403 CONSENT_REQUIRED` until `farmers.consent_given = 1`. Frontend shows a blocking EN/HI/MR Consent Modal on login. | `backend/server.js` (`/api/chat`), `frontend/client/src/App.tsx` (`AppShell`) | `backend/tests/security_and_quality.test.js` |
| **GDPR Data Portability Export** | `GET /api/auth/export` returns the farmer's profile, conversations, messages, and feedback as downloadable JSON. | `backend/server.js` (`/api/auth/export`), `backend/database.js` (`exportFarmerData`) | `backend/tests/security_and_quality.test.js` |
| **Right-to-Erasure Deletion** | `DELETE /api/auth/account` deletes the farmer profile (cascading conversations, messages, feedback) and unlinks uploaded crop images from disk. | `backend/server.js` (`/api/auth/account`), `backend/database.js` (`deleteFarmerAndData`) | `backend/tests/api_gateway.test.js` |
| **Data Retention Policy** | `backend/scripts/retention.js` purges messages and image files older than `RETENTION_DAYS` (default **180 days**) while retaining farmer profiles. | `backend/scripts/retention.js`, `backend/database.js` (`purgeExpiredData`) | `backend/tests/security_and_quality.test.js` |
| **Private Image Storage** | Public `/uploads` static route is removed. `GET /api/images/:messageId` enforces JWT ownership (owning farmer or admin) and path-traversal checks. | `backend/server.js` (`/api/images/:messageId`) | `backend/tests/security_and_quality.test.js` |
| **EXIF / GPS Metadata Stripping** | `GET /api/images/:messageId` re-encodes via `sharp(...).rotate().jpeg()` without `.withMetadata()`, stripping EXIF/IPTC/XMP/GPS tags. | `backend/server.js` (`/api/images/:messageId`) | `backend/tests/security_and_quality.test.js` |
| **PII Scrubbing** | Phone numbers, emails, and 12-digit ID numbers are redacted before saving chat messages or conversation titles. | `backend/services/nlp.js` (`scrubPii`), `backend/server.js` (`/api/chat`) | `backend/tests/nlp.test.js` |
| **Unverified KB Isolation** | `hindi_qa_draft.json` and `placeholder_qa.json` are excluded from production ingestion; unverified chunks trigger an agronomist notice and dose escalation. | `backend/services/dataIngestion.js`, `backend/services/ragAdvisoryEngine.js` | `backend/tests/kb_safety.test.js` |
