# NexaFilm — Creator Draft to UploadIntent Handoff

**Checkpoint:** Phase 3 — creator-facing UploadIntent handoff design  
**Review date:** 2026-12-02 (Asia/Kolkata)  
**Status:** DESIGN PASS; metadata-only handoff implementation + CI + live Preview reservation/reload/cancel/quota-release verification PASS  
**Scope:** Connect an existing PRIVATE/DRAFT video to the existing metadata-only UploadIntent API. No file bytes, upload credentials, provider integration, schema change or publication capability.

## 1. Decision

The creator must start an upload attempt from an existing private draft in Creator Studio. The draft remains the canonical video record; an UploadIntent is a separate, expiring reservation for one selected source-file attempt.

The first handoff stage is **metadata-only preflight and reservation**:

- The creator selects a local file in the browser.
- The browser reads only its file metadata: name, size and browser-reported MIME type.
- The creator explicitly confirms **Prepare upload (metadata only)**.
- The browser sends a small JSON request to the existing `POST /api/studio/uploads` endpoint.
- The server authenticates the actor, re-resolves the actor's active channel, checks that the selected video is a PRIVATE/DRAFT video in that channel, and atomically creates or replays the UploadIntent and quota reservation.
- The UI shows the returned `RESERVED` status and expiry, and clearly says the file has **not** been uploaded.

This stage does not transfer, stream, read or store the file contents. It does not issue a signed URL, provider upload ID, storage key, browser capability or storage credential. It does not complete, process, publish or make the video public.

## 2. Current implementation baseline

The following server pieces already exist on the rebuild branch:

| Surface | Current behavior |
|---|---|
| `POST /api/studio/uploads` | Same-origin, JSON-only request limited to 16 KiB; session authentication; user/network rate limits; required `Idempotency-Key`; strict metadata validation; creates or replays a reservation |
| `GET /api/studio/uploads/[id]` | Authenticated owner-scoped status read; opportunistically expires eligible expired intents and settles the reservation exactly once |
| `DELETE /api/studio/uploads/[id]` | Same-origin authenticated cancellation for eligible intents; expires an already-expired intent; settles quota/counters and writes a deduplicated cleanup outbox request |
| `lib/uploads/create-upload-intent.ts` | Rechecks verified/non-banned account, resolves only the session owner's ACTIVE channel, and binds the video with a compound video/channel lookup requiring PRIVATE + DRAFT |
| `lib/uploads/upload-intent-lifecycle.ts` | Owner-scoped status/cancellation, compare-and-set transitions, exactly-once reservation release and audit/outbox evidence |
| `Video.uploadIntents` | Existing Prisma relation allows the Creator Studio server query to load intent summaries with each draft |

The create response is a safe projection: intent ID, video ID, declared size/type, display filename, policy version, state, expected part count and timestamps. It omits the storage object key, provider upload ID, raw idempotency key/hash material, checksum, object version and capability.

**Implemented since the initial design:** creator-facing file metadata selection, metadata-only reservation UI on private draft cards, owner-scoped active-intent summary hydration, status refresh, reload recovery and cancellation.

**Still not implemented:** intent collection/list API, upload-capability issuance, byte-transfer endpoint/provider, completion/verification endpoint, storage bucket, outbox dispatcher/cleanup worker and media-processing worker.

The historical Phase 3.1/3.3 documents describe the design before Phase 3.4 implementation. This document is the current UI handoff addendum and must be read with the later Phase 3.4.3/3.4.4 implementation evidence in `docs/ROADMAP.md`.

## 3. Creator journey and UI contract

### 3.1 Start from a saved draft

Each PRIVATE/DRAFT item in `Your private drafts` gains a **Prepare upload** action. The action is associated with that exact draft ID. The client must not offer upload preparation from sample cards, public videos, another creator's video or a video outside the signed-in creator's channel.

Opening the action expands an inline/mobile-friendly panel inside the draft card. It does not navigate to a public video page.

### 3.2 Select a local file — metadata only

Use a browser file input restricted in its chooser hint to MP4 and QuickTime MOV. The input's `File` object is inspected only for:

- `name` — display-only filename;
- `size` — declared byte count;
- `type` — browser-reported MIME hint.

The current request schema accepts only `video/mp4` and `video/quicktime`. If the browser reports an empty or unsupported type, show an explicit unsupported-type message instead of inventing a trusted MIME value. Extension and MIME are declarations, not proof of the actual media container or codec.

The UI can check that size is a positive integer and does not exceed the current metadata endpoint's configured maximum (4 GiB). Display the value as the **current provisional admission limit**, not as a promise that the storage provider can accept that file. Server validation remains authoritative.

Never call `arrayBuffer()`, `text()`, `stream()`, FileReader, FormData upload, object-storage SDKs, or construct a fetch body containing the File. Do not create an object URL for playback/preview in this checkpoint. The selected file's contents must remain local and unread.

### 3.3 Confirm and reserve

Before submission, show a compact summary of the filename, declared size and declared type, plus this explicit notice:

> This step records file metadata and reserves upload capacity only. Your video file is not being transferred or stored yet.

The primary action is labelled **Prepare upload (metadata only)** or an equally unambiguous phrase — never “Upload now” or “Upload complete”.

The client sends the following request:

```http
POST /api/studio/uploads
Content-Type: application/json
Idempotency-Key: <random 16–128 character key>
```

```json
{
  "videoId": "<selected private draft ID>",
  "declaredBytes": 1048576,
  "declaredMimeType": "video/mp4",
  "displayFilename": "my-video.mp4"
}
```

The example byte count is illustrative only. The request must be derived from the selected File metadata. Do not send `ownerUserId`, `channelId`, storage key, provider ID, state, part count, part sizes, quota values, checksum or object version.

Generate one idempotency key per intentional file attempt and retain it while that request is pending or its outcome is unknown. A network retry of the same file/metadata must reuse the same key. The server stores only an owner-scoped HMAC digest. Reusing the same key with different normalized metadata is a 409 conflict. A deliberately different file/attempt gets a new key only after the existing active attempt has been resolved.

### 3.4 Render the reserved state

On a successful create/replay, show:

- **Upload intent reserved — file not uploaded**;
- declared file name and size;
- state `RESERVED`;
- expiry time from `expiresAt`;
- a **Cancel reservation** action.

Explain that the reservation consumes the creator's provisional unfinished-intent/byte allowance until cancelled or expired. Do not show “ready to upload”, a progress bar, storage destination, upload speed or completion percentage because no transfer capability exists.

The draft stays **Draft / Private**. No video status, visibility or `publishedAt` field changes as a result of reservation.

### 3.5 Reload and recovery

Do not add a new collection endpoint just for this UI. Extend the existing authenticated `/studio` server-side draft query to select a safe, bounded summary of the latest non-terminal UploadIntent for each returned draft through the existing `Video.uploadIntents` relation. Filter using the authenticated server-resolved channel and owner; select only intent ID, state, declared size/type, display filename, created time and expiry. Do not pass internal keys/provider fields to the client.

Use the existing `GET /api/studio/uploads/[id]` route when a specific intent needs a status refresh. Use `DELETE /api/studio/uploads/[id]` for cancellation and refresh the server-rendered draft list afterward. If a create request times out, refresh Studio or retry with the same idempotency key rather than creating a new attempt blindly.

### 3.6 Cancel or replace a selected file

Cancellation uses the existing DELETE route. A successful `RESERVED → CANCELLED` or expiry transition releases its reservation and active-intent count exactly once. The UI must wait for the server response before presenting cancellation as complete.

If the creator selected a different file, close/cancel the current active intent first, then start a new attempt with a new idempotency key. A completed, rejected, failed, cancelled or expired intent is not reopened; a new attempt has a new intent ID and server-generated quarantine key.

## 4. One-active-attempt rule — implemented and tested

The create service enforces **at most one active UploadIntent per owner/video** inside the existing `SERIALIZABLE` admission transaction. Same-key/same-fingerprint idempotent replay is evaluated first. A different idempotency key for a draft with an active intent in `RESERVED`, `ISSUED`, `RECEIVED`, `VERIFYING` or `QUEUED` returns the safe `video_intent_exists` conflict (HTTP 409).

Sequential different-key requests and five concurrent different-key requests for the same draft are covered by PostgreSQL CI tests. The concurrency test proves only one intent, quota reservation and creation audit event are committed. Bounded serialization retries recheck the active-intent predicate; after retry exhaustion, the service re-reads the owner/video state and returns the stable conflict when another request has already won. No schema constraint or migration was introduced for this guard.

This rule avoids duplicate reserved-byte consumption and keeps the draft card's single current-attempt display deterministic.

## 5. Validation, idempotency and error behavior

The browser provides usability checks only. The API and service remain authoritative.

| Response | Meaning for the creator UI | Required behavior |
|---|---|---|
| 201 | New reservation created | Render returned `RESERVED` projection |
| 200 | Same-key/same-metadata replay | Render the existing returned intent; do not add a second one |
| 400 | Invalid metadata or idempotency header | Explain supported file metadata; preserve the selected file |
| 401 | Session absent/expired | Sign in again, then return to the same Studio draft |
| 403 | Account unverified/banned or channel ineligible | Show safe account/channel message; do not retry automatically |
| 404 | Draft is not owned/eligible | Refresh Studio; do not reveal whether another creator's video exists |
| 409 | Idempotency conflict, active intent or capacity race | Refresh status; retry capacity races with the same key only |
| 413 | Declared file exceeds current configured maximum | Ask creator to choose a smaller file |
| 429 | Rate or reservation quota limit reached | Show server retry guidance; do not create new keys to bypass limits |
| 500 | Server failure | Keep the same key for an outcome-unknown retry; never claim reservation succeeded |

The user-facing UI must not reveal provider errors, storage key, internal audit metadata, owner IDs or raw server stack details. Do not log the raw File object, file contents, idempotency key, auth cookie or any future signed capability.

## 6. Server authorization and data invariants

For create, status and cancel, preserve the existing server rules:

- Session identity is the only source of `ownerUserId`.
- Account must exist, be email-verified and not banned.
- Channel must be ACTIVE and resolved by `ownerUserId` from the session.
- The submitted `videoId` must be resolved with both video ID and the server-resolved channel ID, and must still be `DRAFT` + `PRIVATE`.
- Admin roles do not bypass ownership. Cross-owner intent IDs return a non-disclosing 404.
- Same-origin/CSRF protection, bounded JSON, strict Zod schema, idempotency, per-user/network rate limits and private/no-store responses remain mandatory.
- Filename is normalized display metadata only; never a path, object key or command argument.
- Size and MIME are untrusted declarations. Actual object bytes, container, codec, checksum and immutable object version must be independently verified in a later storage/completion checkpoint.
- Audit rows contain intent/video/actor IDs, declared size/type and outcome metadata only — never capability URLs, raw keys, storage credentials or file bytes.

## 7. Current admission settings — not provider approval

The current `UPLOAD_POLICY_V1` code is configured with:

| Setting | Current code value | Qualification |
|---|---:|---|
| Maximum declared source size | 4 GiB | API admission validation only; not a proven provider-edge cap |
| Target part size | 64 MiB | Server-generated metadata plan only |
| Maximum planned parts | 64 | Metadata plan only |
| Maximum active intents per account | 3 | Admission counter |
| Daily declared-byte quota | 12 GiB | Provisional quota policy; product/cost review remains required |
| Intent lifetime | 24 hours | Server-side expiry |
| User create rate | 10 / 15 min | Server-side rate limit |
| Network create rate | 30 / 15 min | Server-side rate limit |

These values are implementation defaults for metadata reservation and can be reviewed separately. They do not constitute an approved upload product policy, provider guarantee, or permission to issue a capability.

## 8. Explicit no-go gates

The handoff design does not remove or weaken any later gate:

1. **Hard byte-cap proof:** no browser multipart capability until provider-edge enforcement rejects oversized part bodies before excess bytes are accepted. Completion-time rejection alone is not sufficient. If no provider-native hard cap can be proven, evaluate a trusted streaming gateway or another policy that enforces limits before acceptance.
2. **Private storage contract:** no bucket/object access until private ACL, origin isolation, CORS, upload abort, lifecycle/retention, deletion, regional residency and tenant separation are tested.
3. **Capability issuance:** no capability endpoint until short lifetime, one-object/one-operation scope, signed headers, expiry, replay behavior, no read/list/delete permissions and redaction are independently verified.
4. **Completion/verification:** no RECEIVED/VERIFYING/QUEUED transitions until server-side object inspection proves exact bytes, immutable object version and supported checksums.
5. **Workers/outbox:** no processing claim until durable dispatch, idempotent consumers, worker isolation, resource limits, retry/dead-letter and reconciliation are implemented.
6. **Publication:** uploaded or processed media remains PRIVATE and unpublished. Trust & Safety, copyright and a distinct publication decision are still required.

No provider account, paid plan, secret, storage resource, migration, database change, worker, upload capability or Production setting is approved by this design.

## 9. Implementation evidence — metadata-only handoff (2026-12-02)

**Latest implementation commit:** `88caf9142733ea2774fa48ef8d653829746ea9d8` on `rebuild/youtube-style-video-platform`.

- Added a same-draft active-intent guard inside the existing `SERIALIZABLE` create transaction. Same-key/same-fingerprint replay is handled first; a different key for a draft already in `RESERVED`, `ISSUED`, `RECEIVED`, `VERIFYING` or `QUEUED` returns the safe `video_intent_exists` conflict (HTTP 409). Serialization conflicts retry through the existing bounded retry loop before the predicate is checked again.
- Added PostgreSQL CI tests for sequential different-key attempts and five concurrent different-key requests against one draft; only one intent/reservation/audit record may be created. The account-level three-intent concurrency test now uses distinct drafts so it continues to test the account quota independently.
- A first PR run exposed that a contending request could exhaust the bounded Serializable retry budget and return generic `capacity_race` even after another request committed the draft reservation. The final service now re-reads the owner/video's active intent after retry exhaustion and returns `video_intent_exists` (HTTP 409) when the winning reservation is present. This is covered by the same five-way PostgreSQL test.
- Added bilingual `StudioUploadIntentPanel` to each private draft card. It reads only `File.name`, `File.size` and browser-reported `File.type`, clears the file input immediately, and retains only primitive metadata in React state. It sends bounded JSON to the existing create endpoint with a per-attempt `Idempotency-Key`; no File, FormData, stream, FileReader or file bytes are sent.
- Shows a clearly labelled **metadata-only reservation** with filename, declared size/type, state and expiry. Same-key retries retain the key while the outcome is unknown. Conflicts refresh the server-rendered Studio state.
- Adds owner-scoped active-intent summaries to the authenticated Studio server query. The projection contains only ID, state, declared metadata and timestamps; it omits storage object keys, provider IDs, checksums, object versions and capabilities.
- Uses the existing owner-scoped GET route after reload / on status refresh; expired eligible states are settled by the server. Uses the existing same-origin DELETE route to cancel RESERVED/ISSUED reservations and release quota through the existing exactly-once lifecycle service.
- Added an automated source-boundary test proving the panel does not use `arrayBuffer`, `FileReader`, `FormData` or file streams and the server projection does not select internal storage/provider fields.
- GitHub Actions push run [#46725129313](https://github.com/Prakash7920/movieshub/actions/runs/46725129313) and PR run [#46725145154](https://github.com/Prakash7920/movieshub/actions/runs/46725145154): **SUCCESS** — Prisma validation/generation, disposable PostgreSQL migration deploy/status, unit tests (including PostgreSQL concurrency), TypeScript and Next.js production build all PASS.
- Vercel Preview deployment [READY](https://vercel.com/nexa-cead/movieshub/8g319ETWoUJWAVmobjCmVMSbTdb7); branch Preview URL: [movieshub rebuild Preview](https://movieshub-git-rebuild-youtube-style-video-platform-nexa-cead.vercel.app/studio).

**No database schema or migration changes were made.** The existing Preview database, production database, canonical main branch, storage provider, buckets, credentials, capability issuance, byte transfer, workers, playback and publication were not changed or enabled by this implementation. CI database writes were confined to disposable PostgreSQL fixtures and cleaned by tests.

**Live Preview interaction and persistence — PASS (2026-12-02).** The user completed the MP4 metadata-only reservation, refreshed Studio and confirmed the reservation remained visible, then used **Cancel reservation**. Read-only database verification confirms:

- Intent state is `CANCELLED`, with `cancelledAt = 2026-12-02T14:39:01.016Z`.
- The matching quota reservation is `RELEASED` for **2,159,922 bytes**; the quota window's reserved-byte counter is **0** and the account's active-intent counter is **0**.
- Exactly one `UPLOAD_INTENT_CREATED` and one `UPLOAD_INTENT_CANCELLED` audit event exist for the intent.
- Exactly one `UPLOAD_INTENT_CLEANUP_REQUESTED` outbox event exists for the intent, with a stable deduplication key.
- The source video remains `DRAFT`, `PRIVATE`, and `publishedAt = null`. The selected file's bytes were not transferred or stored.

**Latest Preview reliability fix:** commit `02185b2d19c7668a39e33fbabbdb737226c16614` explicitly sets the create transaction's Prisma `maxWait` to 5 seconds and `timeout` to 15 seconds; the route's maximum function duration is 30 seconds and its function region is configured for Singapore. This addresses the previously observed 5-second interactive-transaction expiry without a schema migration.

**Automated/deployment evidence:** GitHub Actions push run [#46799021555](https://github.com/Prakash7920/movieshub/actions/runs/46799021555) and PR run [#46799029497](https://github.com/Prakash7920/movieshub/actions/runs/46799029497) both **SUCCESS** — Prisma validation/generation, disposable PostgreSQL migrations/status, unit tests, TypeScript and Next.js production build all PASS. The Vercel Preview deployment for the same commit is **READY** and its Vercel status check is **SUCCESS**.

**Scope:** no schema migration, provider integration, bucket, secret, upload capability, byte-transfer endpoint, worker, playback or publication was enabled. The cancelled reservation, audit row and cleanup outbox event remain as Preview lifecycle evidence. Canonical main and Production remain untouched.

## 9. Implementation acceptance review

- [x] Draft card action is associated with the authenticated creator's PRIVATE/DRAFT records.
- [x] File picker supplies metadata only; the request is bounded JSON and does not send File bytes or FormData.
- [x] The request uses the selected draft ID and declared metadata; client owner/channel/storage fields are not trusted.
- [x] Same-key/same-payload retry, changed-payload conflict and idempotency behavior are covered.
- [x] Concurrent different-key requests for one video cannot create two active intents.
- [x] Reload reconstructs the active intent from owner-scoped server data; no public/list endpoint was added.
- [x] Status and cancellation use existing owner-scoped routes; quota releases exactly once.
- [x] RESERVED copy explicitly says the file has not been uploaded; no upload progress/capability UI is present.
- [x] The source video remains PRIVATE/DRAFT and `publishedAt` remains null after the reservation lifecycle.
- [ ] Full mobile layout, keyboard/focus and screen-reader QA is not claimed by this checkpoint and remains a separate release-readiness review.
- [x] Unit/API/PostgreSQL concurrency tests, CI, Preview deployment and user-confirmed Preview reservation/reload/cancel round trip are recorded.

**Design + implementation checkpoint exit: PASS.** This checkpoint implements and verifies only metadata-only reservation and its owner-scoped lifecycle. It does not enable file-byte transfer or grant permission to issue storage capabilities. The full mobile/keyboard/screen-reader review remains outstanding as noted above.

**Next gate:** Phase 3 hard-byte-cap feasibility. Prove that a selected storage provider rejects excess bytes before accepting them, or define a trusted streaming-gateway alternative. This is a design/test-plan step only; do not provision paid resources, issue capabilities or accept file bytes until separately approved.
