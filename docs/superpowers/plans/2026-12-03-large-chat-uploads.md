# Large files in chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** Drag files up to 10 GiB into chat and have them reach the bot's computer.

**Architecture:** A resumable raw-bytes upload route beside the base64 RPC one, streamed artifact
storage, and a part-wise computer file write.

**Tech Stack:** Hono, Node streams, Prisma, dockerode, React, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-large-chat-uploads-design.md`

## Global Constraints

- `MAX_LARGE_UPLOAD_SIZE_MB` default 10240; `UPLOAD_MIN_FREE_GB` default 500.
- Piece and part size: 16 MiB. No file is ever held whole in memory on the new path.
- Existing small-file path and `MAX_UPLOAD_SIZE_MB` behaviour unchanged. Mobile unchanged.
- One database migration (`Artifact.size` past 2 GiB), found while building. No commits unless the owner asks.

## Review Focus

- A piece sent at the wrong offset (retry after a lost reply): 409 with the real offset, no corruption.
- More bytes than declared, or `complete` with fewer: refused.
- Another user's or Space's upload id or artifact id: not found.
- A retried `complete` or create after success: returns the same artifact, no duplicate.
- A computer copy that is partial (wrong size): copied again.

## Tasks

### Task 1: Streamed artifact storage

**Files:** `packages/adapter-kit/src/interfaces.ts`, `packages/adapters/src/storage/artifacts.ts`,
`artifact-store-factory.ts`, `packages/core/src/messages/attachments.ts`,
`packages/contracts/src/threads/attachments.ts`. Test: `artifacts.large.test.ts` beside the store.

**Produces:** `ArtifactStore.putStream?({name, mimeType, content}, ctx): Promise<{id}>`,
`getStream?(id, ctx): AsyncIterable<Uint8Array>`; `largeUploadSizeFromEnv(source): number`;
`ArtifactTooLargeError`.

- [ ] Tests: sealed and plain round trip through `putStream`/`getStream`; `get` throws
  `ArtifactTooLargeError` over the cap; env default 10 GiB, `0` disables, junk throws.
- [ ] Implement; video types `video/webm`, `video/x-matroska`, `video/x-msvideo`.

### Task 2: Upload and download routes

**Files:** create `apps/api/src/content/large-uploads.ts`, `apps/api/src/http/upload-routes.ts`;
modify `app.ts`, `env.ts`, `me` contract and its server builder, `content/artifacts.ts`.
Test: `large-uploads.test.ts`.

**Produces:** `POST /api/uploads` -> `{uploadId, offset, chunkSize}` or `{artifactId}`;
`PATCH /api/uploads/:id` (header `upload-offset`) -> `{offset}`;
`POST /api/uploads/:id/complete` -> `{artifactId}`; `DELETE /api/uploads/:id`;
`GET /api/artifacts/:id/content`; `Me.maxLargeUploadSizeBytes?: number`.

- [ ] Tests: the Review Focus cases 1-4, space refusal, type and size refusal.
- [ ] Implement. Auth: session actor plus the cross-site cookie check.

### Task 3: Stream onto the bot computer

**Files:** `interfaces.ts` (`writeFileStream?`), docker sandbox, configured and host-aware
wrappers, supervisor `routes.ts`/`request-limits.ts`/`exec.ts`,
`storage/thread-artifacts.ts`, `runs/assembly/run-runtime.ts`.

**Produces:** supervisor `PUT /computers/:id/files/parts?path=&offset=&final=` (raw bytes).

- [ ] Tests: large current-turn file is streamed, not read whole; skipped when same size is
  present, recopied when not; docker sandbox splits into 16 MiB parts with correct offsets.
- [ ] Implement.

### Task 4: Web composer and file cards

**Files:** create `apps/web/src/lib/large-upload.ts`; modify `send-queue.ts`,
`use-composer-actions.ts`, `lib/pages/artifact-open.ts` and callers.

**Consumes:** Task 2 routes.

- [ ] Tests: pieces and offsets; resume from server offset; 409 resync; size routing.
- [ ] Implement; download of large files is a plain link to the content route.

### Task 5: Settings, docs, verification

- [ ] Compose passthrough, `.env.example`, BondBot changelog.
- [ ] Type check, tests, lint; run the app and drag a file over 200 MiB end to end.
