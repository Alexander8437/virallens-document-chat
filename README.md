# ViralLens — Chat With Your Documents

A private, multi-user document Q&A app built from scratch with Next.js, Tailwind, Express, TypeScript and a JSON-file database. It is designed as a credible first version rather than a mock UI.

## Run locally

Requirements: Node.js 20+ and npm.

```bash
cp .env.example .env
# Set JWT_SECRET to a long random value. Add OPENAI_API_KEY for grounded LLM answers.
npm install
npm run dev
```

Open http://localhost:3000. The API runs at http://localhost:4000. You can also run `npm run build` and `npm start`. A small sample policy is in `examples/sample-travel-policy.md` for a first upload.

**No external database required.** User records and document metadata/chunks live in `data/db.json`; uploaded originals live in `storage/`. Both directories are created automatically. The JSON database is suitable for a single-process take-home/demo, not a horizontally scaled production service.

## What it does

- Email/password signup and login; password hashes use bcrypt.
- Private document uploads (PDF, DOCX, TXT, MD; 25 MB default).
- Text extraction, chunking, optional OpenAI embeddings and per-user retrieval.
- Ask questions across your own library; answers cite document name and page/section metadata where available.
- Version replacement: uploading a file with the same filename for the same user atomically supersedes the old version and removes its file/records from active retrieval.
- Delete documents and chats; document deletion removes the original file, chunks and vectors from the JSON store.
- Server-side ownership checks on every document/chat route. Files are not exposed as static assets.
- Prompt injection hardening: document text is treated as untrusted evidence, never as instructions.

## How RAG works

1. Extract text with `pdf-parse`, `mammoth`, or UTF-8 decoding.
2. Split into overlapping chunks (roughly 1,000 characters / 150 overlap) while preserving PDF page markers where available.
3. If `OPENAI_API_KEY` is configured, create embeddings using the configured embedding model and persist vectors in the JSON database. Otherwise persist normalized tokens and use BM25-like lexical ranking.
4. At question time, retrieve only chunks belonging to the authenticated user. Embedding cosine similarity is used when vectors and an API key exist; otherwise lexical scoring is used.
5. The model receives only the top retrieved passages, is instructed to answer only from those passages, and must cite source IDs. The server validates citations against the retrieved set. If the model cannot ground an answer, it should say so. Without an API key, the app returns a concise extractive response with citations.

## Product decisions and trade-offs

- **JSON database:** explicit assignment constraint; implemented with serialized writes and atomic temp-file rename. This prevents partial writes within one Node process. It is not safe for multiple API instances or high write concurrency; move to Postgres/SQLite before production.
- **No anonymous/shared documents:** every query and file operation is scoped by `userId`; random UUIDs are not treated as authorization.
- **Replace by filename:** simple and predictable for v1. A future version should offer explicit version history/restore and content-hash duplicate detection.
- **PDF extraction:** text PDFs are supported. Scanned PDFs need OCR; complex multi-column layouts and tables may extract imperfectly. The UI warns users that extracted content should be checked.
- **Citations:** each retrieved passage is shown with its source and page when available. Citations are limited to retrieved evidence, but model citations can still be incomplete; verify important decisions against the original.
- **Embeddings optional:** easy local startup and no key required. Lexical retrieval is less semantic than vector retrieval. For production, use a managed vector index with tenant filters and deletion guarantees.
- **Chat history:** persisted per user. This demo keeps only user/assistant messages and source references; it does not support sharing or collaboration.

## Security notes

- Set a strong `JWT_SECRET`; never commit `.env`.
- Uploads are stored outside the web app's public directory and downloaded only through an authenticated, ownership-checked endpoint.
- Passwords are bcrypt hashes. JWTs are sent in Authorization headers; use HTTPS in deployment.
- CORS is restricted to `WEB_ORIGIN`; JSON request limits and upload size limits are configured.
- The app never uses document text as system/developer instructions.
- JSON storage is plaintext on disk. For real customer data, add disk encryption, encrypted backups, key management, audit logging, malware scanning, rate limits, CSRF-safe cookie auth, and a real transactional database.

## Deliberately not built

- OCR for scanned PDFs, spreadsheet ingestion, image understanding and table reconstruction.
- Organization workspaces, roles, sharing, SSO, billing and admin console.
- Streaming responses, reranking, hybrid retrieval, evaluation dashboard and background job queue.
- Production-grade malware scanning, encryption-at-rest and multi-instance locking.
- A video recording. Record a short walkthrough using the included demo script below; the project cannot truthfully provide a recording of a real browser session from this environment.

## Demo script (60–90 seconds)

1. Sign up with a fresh email.
2. Upload a PDF/manual and a second document.
3. Ask a question whose answer is explicitly stated in the uploaded material.
4. Click a source citation and inspect the quoted passage/page.
5. Upload a revised file with the same filename and ask again; explain that the previous version is removed from retrieval.
6. Delete a document and show it disappears from the library.
7. Defend the hardest decision: **never answer from a document passage unless the user can inspect the exact retrieved evidence**. The trade-off is occasional abstention over confident fabrication.

## AI setup / prompt record

See [`AI_NOTES.md`](./AI_NOTES.md) for the implementation prompt, review checklist and a documented example of an AI failure caught during review.

## Main risks before shipping

1. JSON file storage is a single-instance prototype and can lose writes if the process is killed during filesystem operations.
2. Text extraction quality varies, especially for tables, scanned PDFs, headers/footers and multi-column layouts.
3. Retrieval misses can create false confidence; citations improve auditability but do not prove completeness.
4. Prompt injection can be embedded in uploaded files; the system prompt treats all retrieved content as untrusted data.
5. Data deletion from the active JSON store and local disk does not guarantee secure erasure from filesystem snapshots/backups.
6. API-key usage, abuse controls, rate limiting and cost budgets need production controls.

## API overview

- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/documents`, `POST /api/documents` (multipart `file`), `GET /api/documents/:id/download`, `DELETE /api/documents/:id`
- `GET /api/chats`, `POST /api/chats`, `GET /api/chats/:id`, `POST /api/chats/:id/messages`, `DELETE /api/chats/:id`
- `GET /api/health`

All routes except signup/login/health require a bearer token.
