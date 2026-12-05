# NexaFilm — Upload Intent Architecture and Threat Model

**Checkpoint:** Phase 3.1 — design only  
**Status:** Design baseline complete; no upload capability is implemented or enabled.

## 1. Decisions and non-goals

1. The browser never receives storage credentials. It receives only a short-lived, object-scoped upload capability minted by the server after authorization and quota reservation.
2. Source media lands in a private quarantine namespace. It is not readable by the public web, public CDN, other creators or unauthenticated users.
3. An upload intent is a server-created, expiring, idempotent reservation bound to one verified user, one channel they own, one draft video and one immutable object key.
4. Client metadata (filename, extension, MIME type, declared size, duration, codec and checksum) is untrusted. Actual object size, checksum and media properties are independently verified.
5. Upload completion never publishes content. Processing readiness and publication/moderation are separate decisions; completed uploads remain private and unpublished.
6. Storage and processing providers are not selected. This defines a provider contract and selection gates, not a vendor integration.
7. No remote-URL import, public playback, monetization, signed playback URL or automatic publication is in scope.

**This checkpoint adds no upload API, storage SDK, worker, queue, database model/migration, secret, bucket, provider account or deployment configuration.**

## 2. Current implementation baseline
- `/studio` is authenticated and resolves a channel using the server session's `user.id` as `Channel.ownerUserId`.
- Creator mutations check account existence, banned status, email verification and ownership. Admin roles do not override another creator's ownership.
- Existing request guards enforce same-origin mutations and bounded JSON bodies. The rate limiter uses HMAC-derived keys and PostgreSQL buckets.
- Prisma defines `Video` (`DRAFT`, `PROCESSING`, `READY`, `FAILED`, `BLOCKED`, `REMOVED`) and `VideoAsset` (`QUARANTINED`, `SCANNING`, `TRANSCODING`, `READY`, `FAILED`, `REMOVED`). `VideoAsset` stores an opaque object key, provider refs, SHA-256, byte size, MIME type, dimensions/duration and status.
- No `UploadIntent` model, upload route, media worker, storage provider config or dedicated NexaFilm database is currently available for live integration tests.
- `docs/ARCHITECTURE.md` requires private media storage, opaque object keys and a separate processing/delivery provider.

The video models do not provide one-time upload authorization, idempotency, quotas, expiry, immutable object identity, recovery or cleanup. Those controls must be designed before transfer is enabled.

## 3. Target architecture and trust boundaries

```text
Creator browser (untrusted)
  | authenticated same-origin JSON + Idempotency-Key
  v
NexaFilm API: verify session, verified account, channel owner, quotas
  | transaction: reserve draft + UploadIntent + audit/outbox  | issue short-lived object-scoped upload capability
  v
Private quarantine storage <- browser uploads bytes; no storage credentials
  | authenticated completion; server verifies owner, object, size,
  | checksum and immutable version/generation
  v
Completion verifier + durable job/outbox -> isolated media worker
  | signature/format validation, malware checks, media probing
  | constrained transcode and derived renditions
  v
Private accepted-asset namespace -> READY only after all gates pass
  v
Separate moderation/publication decision (never upload completion)
```

### Trust boundaries

- **Browser → application:** all fields and media declarations are attacker-controlled. Authenticate every mutation; authorize from the session, not request fields. Enforce same-origin/CSRF protection and small JSON limits.- **Browser → storage:** a signed capability is a bearer secret. Scope it to one exact key and one write operation; use HTTPS, restrictive CORS, required signed headers and short expiry. Never grant list/read/delete permissions.
- **Storage → application:** provider metadata and webhooks are untrusted until signatures are checked and the object is independently inspected. Never trust a browser completion assertion.
- **Application → worker:** use durable authenticated jobs with unique IDs and idempotent processing. Users cannot call workers or choose object keys.
- **Worker → parser:** uploaded bytes are hostile. Run probes, scanners and transcoders in isolated, resource-limited processes with no general network access and no shell interpolation.
- **Private media → delivery:** source/quarantine stays private. Only approved derived assets may be promoted to a separate delivery namespace after security, moderation and publication gates.

## 4. Upload lifecycle

1. **Create intent:** creator submits small JSON metadata with an `Idempotency-Key`. Server authenticates the session; requires an existing, verified, non-banned account and an active channel owned by that user; validates metadata against server policy; checks user/channel quotas, concurrent intents and rate limits.
2. **Reserve atomically:** one DB transaction creates or associates a private `DRAFT` video, creates an `UploadIntent` with a server-generated immutable quarantine key and expiry, reserves quota/pending capacity, and writes audit/outbox records. A failed transaction creates no usable intent.
3. **Issue capability:** after reservation, server returns intent ID, exact upload destination, required headers and expiry. Capability permits one write to one generated key, with provider-enforced size constraints and no read/list/delete permissions. Target expiry: five minutes; final value is provider-dependent.
4. **Transfer bytes:** browser uploads over HTTPS to private quarantine storage. CORS allows only configured NexaFilm origins. Client can report progress but cannot alter the object key or policy.
5. **Complete:** authenticated same-origin request supplies only the intent identifier (plus observed upload token/version if required). Server reloads by `(intentId, ownerUserId)`, verifies state/expiry, then independently checks object existence, exact key, byte size, checksum and immutable version/generation.
6. **Queue safely:** transactionally transition the intent once, record the verified object version and enqueue a durable outbox/job. If queue publication fails after commit, an outbox dispatcher retries; never lose jobs between DB commit and queue send.
7. **Scan and probe:** worker claims the job idempotently, checks magic bytes and allowlisted media container/codec, runs malware checks where supported, and probes duration, tracks, dimensions and stream structure under CPU/memory/time limits.
8. **Transcode:** only verified media is transcoded in isolation to approved delivery renditions. Each attempt has a unique job/asset version. Output checksums and metadata are recorded; partial outputs are never served.
9. **Finish:** asset becomes `READY` only after every required rendition passes verification. Video remains `PRIVATE` and unpublished (`publishedAt = null`) until separate moderation/publication workflow permits release.
10. **Reconcile and clean:** periodic server-side sweeper expires unused intents, aborts incomplete multipart sessions, removes orphaned quarantine objects and releases reserved quota exactly once. Deletion failures are retried and surfaced to operations.
## 5. State model

Keep intent lifecycle separate from the existing `VideoStatus` and `AssetStatus` enums.

| Upload intent state | Meaning | Allowed next states |
|---|---|---|
| `RESERVED` | DB reservation committed; capability not yet issued | `ISSUED`, `CANCELLED`, `EXPIRED` |
| `ISSUED` | Short-lived upload capability minted | `RECEIVED`, `CANCELLED`, `EXPIRED`, `REJECTED` |
| `RECEIVED` | Object observed; not yet trusted | `VERIFYING`, `REJECTED`, `EXPIRED` |
| `VERIFYING` | Server is checking immutable object identity and policy | `QUEUED`, `REJECTED`, `FAILED` |
| `QUEUED` | Verified source and durable processing job recorded | `COMPLETED`, `FAILED`, `REJECTED` |
| `COMPLETED` | Upload lifecycle closed; source lifecycle handed off | terminal |
| `CANCELLED`, `EXPIRED`, `REJECTED`, `FAILED` | Terminal close-out; reserved capacity released once | terminal |

The associated `VideoAsset` starts `QUARANTINED`, then moves through `SCANNING` and `TRANSCODING`; only validated output reaches `READY`. The `Video` remains `DRAFT`/`PRIVATE` during upload and processing. `VideoStatus.READY` means technically processed, not publicly published. No upload/worker transition may set `visibility=PUBLIC` or `publishedAt`.

All transitions use conditional updates/CAS against the expected current state. Duplicate completion, duplicate webhook and duplicate job delivery must be safe and idempotent. Terminal states cannot be reopened; retries create a new attempt/version with an explicit relationship to the prior attempt.
## 6. Logical data contract for a future UploadIntent

This is a design contract, not a Prisma migration. Final fields/types must be reviewed against the selected storage provider and dedicated database before implementation.

| Field | Purpose / constraint |
|---|---|
| `id` | Unpredictable opaque primary identifier; never grants access by itself |
| `ownerUserId`, `channelId`, `videoId` | Immutable foreign-key bindings; owner/channel relation rechecked on every user action |
| `idempotencyKeyHash` | HMAC/hash of client idempotency key; unique with `ownerUserId` |
| `requestFingerprint` | Hash of normalized request fields; detects same key reused with different payload |
| `storageObjectKey` | Server-generated unique key in quarantine namespace; never accepted from client |
| `declaredBytes`, `declaredMimeType`, `displayFilename` | Untrusted request metadata for policy/preflight/UI only; filename is display-only |
| `verifiedBytes`, `sourceSha256`, `objectVersion` | Written only after independent server/provider verification |
| `state`, `expiresAt`, `capabilityExpiresAt` | Explicit lifecycle and expiry controls; terminal states immutable |
| `attemptCount`, `failureCode` | Bounded retry accounting and non-sensitive machine-readable failure reason |
| `createdAt`, `updatedAt`, `completedAt`, `cancelledAt` | Lifecycle timestamps and reconciliation |Required database guarantees: unique `(ownerUserId, idempotencyKeyHash)`, unique `storageObjectKey`, indexes on `(state, expiresAt)`, `(ownerUserId, createdAt)` and `(channelId, state)`, foreign keys with deliberate deletion behaviour, and conditional state updates. Store no raw signed URL, storage secret, bearer capability, or plaintext idempotency key. Keep audit metadata free of secrets, full filenames where sensitive, and raw provider responses.

### Idempotency and replay contract

- Require a high-entropy client-generated key for create-intent; normalize and HMAC it server-side with a dedicated secret (or an existing suitable server secret after rotation/usage review).
- Same owner + same key + same normalized request fingerprint returns the existing intent state; it never creates another draft, quota reservation or object key.
- Same owner + same key + different fingerprint returns `409 Conflict` and does not mutate the original intent.
- Capability re-issue is allowed only for an eligible active intent with no verified object accepted. Re-issue does not mint a new intent or object key; old capability expiry must be bounded and replay-safe.
- A completion request is idempotent: only the first conditional transition records the verified object version and creates the durable job. Later identical requests return the current safe state; mismatched versions are rejected and investigated.
- Rate limit create, re-issue, complete, cancel and status separately by authenticated user and network identity. Do not rate-limit large byte transfers through Next.js; enforce transfer controls at storage/provider edge.

## 7. Provider contract and upload constraints

A provider is eligible only if documented APIs support every mandatory control below. Do not weaken controls to fit an unsuitable provider.

- Private bucket/container by default; anonymous access, listing and public source URLs disabled. Separate quarantine/source and accepted/delivery namespaces with least-privilege service identities.
- Capability scoped to one generated key and one write method, short TTL (design target: five minutes), HTTPS and only required headers. No bucket credentials or list/read/delete grants reach the browser.
- Hard enforcement of maximum object bytes before/during transfer (provider upload policy/conditional upload or trusted gateway). A declared-size check after a full upload is not a sufficient DoS/storage-cost control. If unavailable, provider fails selection.- Conditional single-create semantics where possible, plus object version/generation identity or an equivalent way to prevent capability replay/overwrite from changing bytes after verification.
- Cryptographic checksum support or independently verifiable provider checksum metadata. Multipart upload requires server-controlled part size/count, completion, abort and lifecycle cleanup.
- Restrictive CORS for exact NexaFilm origins and required methods/headers. CORS is not authorization; the signed capability remains the access control.
- TLS in transit, encryption at rest, region/residency controls, access logs, lifecycle rules, deletion APIs, operational audit and cost visibility.
- Ability to abort/delete orphaned objects and multipart sessions, inspect size/version/checksum, and keep source objects private throughout processing.

### Policy parameters required before implementation

Use one server-side policy module, not request-supplied limits or browser-only checks. Initial numeric values are deliberately not invented here; they require provider/cost/product decisions in a later checkpoint.

- Allowed container/codec combinations and display filename extensions.
- Maximum bytes, duration, resolution, frame rate, audio tracks and stream count.
- Per-user daily bytes, per-channel quota, pending-intent count and concurrent transfers.
- Intent lifetime, capability TTL, retry count, multipart part size/count and cleanup grace period.
- Worker CPU, memory, wall-clock, disk and output-size ceilings; permitted rendition ladder.
- Retention for failed, rejected, cancelled and abandoned source objects.

Reject unknown or mismatched media formats; never widen policy because a creator submits a different MIME type or extension.
## 8. Proposed application surface (future implementation)

These are route contracts for later checkpoints, not routes added in Phase 3.1.

| Method / route | Purpose | Security rule |
|---|---|---|
| `POST /api/studio/uploads` | Create/return idempotent intent; metadata only | Verified session, active owned channel, same-origin JSON, idempotency key, quota and per-user/IP limit |
| `POST /api/studio/uploads/[id]/capability` | Mint/re-issue short upload capability | Owner-bound active intent; no accepted object; strict re-issue budget; capability never persisted/logged |
| `POST /api/studio/uploads/[id]/complete` | Verify object and queue processing | Owner-bound intent; server-side object/checksum/version validation; conditional transition |
| `GET /api/studio/uploads/[id]` | Poll safe processing state | Owner-bound; no object key, signed URL, provider reference or other creator data |
| `DELETE /api/studio/uploads/[id]` | Cancel eligible intent and request cleanup | Owner-bound, idempotent; client never chooses a storage key |

Completion and cancellation race through conditional state transitions. If cancellation wins, completion cannot queue processing. If completion wins, cancellation becomes a separately authorized delete request with durable cleanup. Responses disclose no secrets or cross-tenant existence details.

## 9. Threat model

| Threat / abuse | Required control | Verification evidence required later ||---|---|---|
| Anonymous or unverified user uploads | Session required; verified, non-banned account; active owned channel | 401/403 tests for anonymous, banned, unverified, closed/suspended channel |
| IDOR / forged owner or channel ID | Derive actor from session; query intent by ID + owner; owner relation recheck at create, capability, status, complete and cancel | Cross-user and altered-ID tests return safe denial; no storage call |
| CSRF / cross-origin mutations | Same-origin guard, JSON-only bounded metadata requests | Origin/referrer spoofing and non-JSON tests |
| Replay / duplicate create | Idempotency key hash + request fingerprint + unique constraint | Same key/same payload creates one reservation; same key/different payload returns 409 |
| Signed URL leakage or replay | Short-lived exact-key write capability; redact URLs; immutable version/conditional create; reissue budget | Verify scope, expiry, replay, overwrite and log redaction against selected provider |
| Oversized or cost-amplifying transfer | Provider-enforced byte cap; pre-reserved quota; rate/concurrency/daily limits; abort and lifecycle cleanup | Reject over-limit before storage accepts full bytes; quota race/concurrency tests |
| MIME spoofing / malformed or polyglot media | Allowlist plus magic-byte and deep media probe; declared MIME/extension are hints only | Malformed, mislabeled, unsupported and parser edge-case corpus |
| Malware / parser exploit | Scan where available; sandboxed parser/transcoder; no network; non-root; patched tooling; resource ceilings | Worker isolation tests, malicious sample corpus, resource exhaustion tests |
| Object overwrite after validation | Version/generation binding or immutable promotion copy; source object version pinned in DB | Upload replay after verification cannot alter processed bytes |
| Queue loss / duplicate job | Transactional outbox, idempotent worker, unique job/asset version | Simulate commit-before-enqueue crash, duplicate delivery and worker restart |
| Webhook spoof/replay | Verify provider signature, timestamp and event ID; deduplicate; query provider object independently | Invalid signature, stale/duplicate event and forged object tests |
| Quarantine exposure | Private ACL, no public CDN origin, no list permission, separate service identities | Anonymous GET/list denied; another creator cannot read object |
| Orphan upload / quota leak | Expiry sweeper, multipart abort, deletion retry and exactly-once quota release | Timeout, partial multipart, delete failure and repeated sweep tests |
| Cross-tenant worker access | Worker obtains object key from DB using internal IDs, never job-supplied path | Worker cannot process arbitrary client-supplied object path |
| Log/telemetry secret exposure | Redact signed URLs, tokens, auth headers, raw filenames and provider responses | Snapshot/log tests using sensitive sentinel values |
| Storage/worker denial of service | Per-user/IP rates, concurrency/byte quotas, queue backpressure and CPU/memory/time limits | Load, race, resource and budget-threshold tests |
| Unintended publication | `READY` is processing state only; video stays PRIVATE and unpublished until a separate release decision | Assert upload/worker transitions leave visibility PRIVATE and `publishedAt` null |
Residual risks include novel parser vulnerabilities, provider outages, stolen sessions, abusive but technically valid content and legal/copyright disputes. Mitigations also require patching, incident response, account recovery, trust/safety policy and human review; antivirus alone is not a content-safety system.

## 10. Audit, observability and recovery

- Record `UPLOAD_INTENT_CREATED`, `UPLOAD_CAPABILITY_ISSUED`, `UPLOAD_COMPLETED`, `UPLOAD_REJECTED`, `UPLOAD_CANCELLED`, `UPLOAD_EXPIRED`, `UPLOAD_CLEANUP_FAILED`, `MEDIA_SCAN_FAILED` and processing transitions. Audit rows contain actor, intent/video IDs, outcome, reason code and timestamps, not signed URLs, credentials or raw payloads.
- Correlate intent, asset and worker attempt IDs across API, storage and queue logs. Never log authorization headers or capability query strings.
- Metrics: intents created/expired, bytes accepted/rejected, active transfers, quota denials, capability reissues, checksum mismatches, scan/probe/transcode duration/failures, queue age, orphan objects and cleanup backlog. Alert on unexpected public ACLs, repeated auth denials, cost spikes and stuck quarantine objects.
- Use bounded retries with exponential backoff and a dead-letter/manual-review path. Never silently mark a failed asset READY. Reconciliation compares DB intents/assets with provider objects and safely resolves discrepancies.
- Account deletion, channel closure, content removal and legal holds require explicit retention/erasure rules. A legal hold blocks automatic deletion only through an authorized audited path; creators cannot override it.

## 11. Implementation gates and sequencing

No gate below is implicitly approved by this design. Each implementation checkpoint must be reviewed and passed before moving on.

1. **3.2 — Policy and provider selection:** compare cost, transfer limits, enforced size policy, resumability, versioning, checksums, private ACL, region, CORS, deletion, audit, worker/transcode options and portability. Choose exact caps, formats and quotas. No paid account without explicit approval.
2. **3.3 — Data model and authorization:** design `UploadIntent`/outbox/quota schema against the dedicated DB. Migrations only after DB provisioning and separate approval. Add owner/banned/verified/channel-state tests.
3. **3.4 — Intent API:** metadata validation, idempotency, rate/quota reservation, expiry, audit and transactional outbox. Byte transfer stays disabled until provider contracts pass.4. **3.5 — Storage capability + completion:** private quarantine, short capability, enforced byte limits, immutable object identity, checksum verification, multipart cancellation/cleanup.
5. **3.6 — Quarantine and worker safety:** scan/probe, sandboxing, resource caps, idempotent jobs, safe retries and reconciliation.
6. **3.7 — Transcode and asset lifecycle:** output validation, renditions, asset versioning, cleanup and truthful creator progress. Readiness never publishes.
7. **3.8 — Upload security QA:** abuse corpus, concurrency/replay, tenant isolation, storage ACL, worker isolation, recovery, observability and responsive creator UX. Public upload remains blocked until Trust & Safety/legal release gates are satisfied.

## 12. Phase 3.1 acceptance record

- [x] Current application/schema/security baseline documented accurately.
- [x] Target data flow and trust boundaries documented.
- [x] Owner-bound authorization, capability scope, idempotency, expiry, quota and replay controls specified.
- [x] Upload intent and media asset state machines separated.
- [x] Storage provider hard requirements and undecided policy parameters recorded.
- [x] Threats, mitigations and required future verification evidence documented.
- [x] Queue/outbox, worker isolation, audit, observability, cleanup and recovery included.
- [x] Implementation sequence and explicit approval gates recorded.
- [x] No upload transfer, provider, migration, database, secret or Production capability enabled.

**Phase 3.1 exit: design PASS only.** This is not approval to provision a provider, create secrets, migrate a database, enable upload routes or accept public content.