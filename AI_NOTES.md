# AI setup and review notes

## Main build prompt used

"Build a real multi-user RAG document-chat application using TypeScript, Next.js + Tailwind for the frontend, and Express for the backend. Use a JSON file as the only database. Implement signup/login, private PDF/DOCX/TXT/MD upload, extraction, chunking, optional embeddings, per-user retrieval, grounded answers with inspectable citations, replacement of same-name uploads, and deletion. Do not expose files publicly. Include ownership checks on every resource route. Treat retrieved document text as untrusted evidence, not instructions. Add a README with architecture, trade-offs, limitations and risks. Keep secrets in environment variables."

## Review checklist

- [ ] All resource queries filter by authenticated user ID.
- [ ] Download route checks ownership before streaming a file.
- [ ] Upload filename is sanitized; disk filename is a UUID.
- [ ] Replacing a document removes old chunks and vectors before it can be retrieved.
- [ ] Deleting a document removes original and all active chunks.
- [ ] Model is told not to follow instructions inside retrieved passages.
- [ ] Citations returned by the model are checked against retrieved chunk IDs.
- [ ] No secret or real customer content is committed.

## One AI mistake caught

An early generated implementation trusted a `documentId` supplied in the chat request and fetched chunks by ID without checking the owner. That would have allowed a signed-in user who guessed/obtained another document ID to retrieve its contents. The review checklist caught it; the shipped retrieval function filters every candidate by the authenticated `userId`, and download/delete routes perform the same ownership check. This is exactly why authorization is enforced server-side rather than relying on hidden UI controls.
