# NexaFilm — Upload Intent Data Model, Quota Ledger and Authorization Contract

**Checkpoint:** Phase 3.3 — logical design and test contract only  
**Review date:** 2026-11-29 (Asia/Kolkata)  
**Status:** Design PASS with a mandatory storage byte-cap implementation blocker  
**Scope:** Logical schema, transactional invariants, owner authorization and adversarial test plan. No Prisma model, migration, API route, provider SDK, storage account, secret, database or upload capability is created.

## 1. Decision summary

Phase 3.3 defines four durable records and one immutable multipart plan:

1. **UploadIntent** — one owner-bound attempt to upload one source file to one server-generated private quarantine key.
2. **UploadPartPlan** — the exact, server-authored part-number/expected-byte manifest for an intent. The creator cannot add, resize or reorder parts.
3. **UploadQuotaReservation** — one exactly-once reservation/commit/release ledger row per intent.
4. **UploadQuotaWindow / UploadAccountUsage** — atomic counters used to enforce byte windows and account-level active-intent/transfer limits under concurrent requests.
5. **OutboxEvent** — durable, deduplicated events written in the same transaction as the state change that requires asynchronous work.

The browser is never an authority for ownership, channel identity, quota, object key, part plan, object version, checksum, intent state or processing state. Those values are created or verified by the server.

**Hard byte-cap finding:** a fixed part plan plus completion-time size verification does not prove the storage edge rejects excess bytes before they are accepted. AWS documents `Content-Length` on `UploadPart`, but browser JavaScript cannot directly set that forbidden header; a presigned multipart URL alone is therefore not treated as a proven per-part byte ceiling. Until a real proof demonstrates provider-edge enforcement, NexaFilm MUST NOT issue browser multipart capabilities. The fallback is a trusted streaming upload gateway with byte counting/backpressure, or a different provider upload policy that proves pre-acceptance limits. A post-upload rejection is not a cost/DoS control.

## 2. Non-goals and implementation boundary

This checkpoint does not:
- add models to `prisma/schema.prisma`;
- create migrations or run database commands;
- create storage buckets, provider accounts, credentials, secrets or webhook endpoints;
- enable browser uploads, upload routes, processing workers or public playback;
- change Production, the existing database or PR merge state.

The proposed 4 GiB maximum source size, 64 MiB part target, 120-minute duration, one active transfer, three unfinished intents, 24-hour intent expiry and 15-minute capability lifetime remain **provisional policy values** from Phase 3.2. They are not runtime limits. Provider proof, cost and legal review are still required.

## 3. Logical entity model

### 3.1 UploadIntent

One row represents one idempotent creator upload attempt.

| Field | Logical type | Rule |
|---|---|---|
| `id` | opaque ID | Server-generated, unpredictable identifier; not an authorization capability |
| `ownerUserId` | User FK | Immutable actor from the authenticated session |
| `channelId` | Channel FK | Immutable channel resolved as owned by `ownerUserId` |
| `videoId` | Video FK | Immutable draft associated with the same channel |
| `idempotencyKeyHash` | fixed-length digest | HMAC of the client key; never store the raw key |
| `requestFingerprint` | fixed-length digest | Hash of canonical validated metadata and policy version |
| `storageObjectKey` | opaque private key | Unique server-generated quarantine key; never accepted from a client |
| `declaredBytes` | unsigned integer | Untrusted creator declaration used only for reservation and plan construction |
| `declaredMimeType` | bounded string | Untrusted hint; never treated as file proof |
| `displayFilename` | bounded string | Display-only, normalized, not used in paths or commands |
| `policyVersion` | bounded identifier | Immutable reference to the server policy that created the intent |
| `state` | enum | State machine in Section 5; transitions use compare-and-set |
| `providerUploadId` | nullable opaque string | Private provider multipart/session reference; never returned to client or logged |
| `expectedPartCount` | integer | Server-derived from declared bytes and immutable plan |
| `verifiedBytes` | nullable unsigned integer | Set only from independently inspected completed object |
| `sourceSha256` | nullable 32-byte digest | Set only after independent checksum verification |
| `objectVersion` | nullable opaque string | Immutable provider version/generation pinned after verification |
| `expiresAt` | timestamp | Intent expiry, evaluated server-side on every action |
| `capabilityExpiresAt` | nullable timestamp | Latest issued capability expiry; no capability URL/token is persisted |
| `attemptCount` | integer | Bounded capability/verification attempt accounting |
| `failureCode` | nullable enum/string | Non-sensitive machine-readable failure reason |
| `createdAt`, `updatedAt` | timestamps | Record lifecycle |
| `receivedAt`, `verifiedAt`, `queuedAt`, `completedAt`, `cancelledAt` | nullable timestamps | Set once for the matching transition |

**Required uniqueness and indexes**
- Unique `(ownerUserId, idempotencyKeyHash)`.
- Unique `storageObjectKey`.
- Index `(state, expiresAt)` for expiry/reconciliation.
- Index `(ownerUserId, createdAt)` and `(channelId, state)`.
- Index `(videoId, createdAt)` if attempts/retries are retained.
- Ownership bindings are immutable after creation. FK deletion behaviour must not erase audit or quota evidence silently; user/channel deletion must use an explicit, authorized cancellation/retention workflow.

### 3.2 UploadPartPlan

One row per planned part. This is server-authored immutable intent data, not a client-uploaded manifest.

| Field | Logical type | Rule |
|---|---|---|
| `id` | opaque ID | Server-generated |
| `uploadIntentId` | UploadIntent FK | Parent intent |
| `partNumber` | integer | Contiguous, 1-based number within provider limit |
| `expectedBytes` | unsigned integer | Exact server-derived size for this part |
| `expectedChecksum` | nullable digest | Present only if computed before upload or supplied through a supported trusted flow |
| `observedBytes` | nullable unsigned integer | Provider-observed size after part upload/listing |
| `observedChecksum` | nullable digest | Provider checksum, validated against supported semantics |
| `providerEtag` | nullable opaque string | Internal completion token only; not assumed to be a cryptographic checksum |
| `status` | enum | PLANNED / OBSERVED / VERIFIED / REJECTED |
| `createdAt`, `updatedAt` | timestamps | Audit |

Constraints:
- Unique `(uploadIntentId, partNumber)`.
- Part numbers are contiguous from 1 to `expectedPartCount`; no extra number is accepted.
- `expectedBytes > 0`; all non-final parts use the configured fixed part size; the final part is exactly the remaining declared bytes.
- Sum of all `expectedBytes` equals `declaredBytes` at intent creation.
- Once any capability is issued, part number and expected size cannot be changed. A changed file/size requires a new intent and new object key.
- A retried upload may replace the same part number only while the intent is active; final completion re-reads provider part metadata and pins the exact resulting object version/checksum.

### 3.3 UploadQuotaReservation

Exactly one reservation ledger row per intent.

| Field | Logical type | Rule |
|---|---|---|
| `id` | opaque ID | Server-generated |
| `uploadIntentId` | unique UploadIntent FK | One reservation for one intent |
| `ownerUserId` | User FK | Same immutable owner as the intent |
| `quotaWindowId` | UploadQuotaWindow FK | Window selected at reservation time; retained across midnight |
| `reservedBytes` | unsigned integer | Equals the accepted declared reservation amount |
| `verifiedBytes` | nullable unsigned integer | Actual accepted bytes; must equal declared amount for this fixed-part policy |
| `state` | enum | RESERVED / COMMITTED / RELEASED |
| `createdAt`, `committedAt`, `releasedAt` | timestamps | Exactly one terminal timestamp |

Rules:
- Reservation creation and quota counter increment occur in the same database transaction as intent/draft creation.
- `RESERVED → COMMITTED` is permitted only after verified object size, checksum and immutable object version pass all gates.
- `RESERVED → RELEASED` is permitted on cancellation, expiry, rejection or terminal failure.
- `COMMITTED` and `RELEASED` are terminal. Repeated completion/sweeper/cancel calls must not increment, decrement or release quota again.
- The reservation row is the idempotency guard; never infer release from intent state alone.

### 3.4 UploadQuotaWindow and UploadAccountUsage

Two logical counters keep byte windows separate from active-account limits.

**UploadQuotaWindow**
- `id`, `ownerUserId`, `windowStart`, `windowEnd`
- `maxBytes`, `reservedBytes`, `committedBytes`
- `createdAt`, `updatedAt`
- Unique `(ownerUserId, windowStart)`; check all counters are non-negative.
- Admission rule: `committedBytes + reservedBytes + newReservationBytes <= maxBytes`.
- At accepted completion, subtract reservation from `reservedBytes` and add actual verified bytes to `committedBytes` atomically. At terminal failure, subtract reservation exactly once.
- The intent stores its quota window reference, so an intent expiring after midnight releases the original reservation, not the new day's bucket.

**UploadAccountUsage**
- `ownerUserId` unique User FK
- `activeIntentCount`, `activeTransferCount`
- `updatedAt`
- Enforce account-level unfinished-intent and concurrent-transfer maxima with atomic conditional updates. Proposed Phase 3.2 limits are 3 unfinished intents and 1 active transfer; not enabled until policy approval.
- Each intent has a reservation/usage lifecycle record so counter decrement can happen exactly once. Reconciliation can rebuild counters from live reservation rows if drift is detected.

Use a serializable transaction or row-level lock/conditional `UPDATE ... WHERE current + delta <= limit`; retry serialization conflicts a bounded number of times. An application-side read-then-write check is insufficient under concurrency.

### 3.5 OutboxEvent

A durable event is committed with the state change that requires asynchronous work.

| Field | Logical type | Rule |
|---|---|---|
| `id` | opaque ID | Stable event identity, also used for consumer idempotency |
| `aggregateType`, `aggregateId` | bounded identifiers | e.g. UploadIntent + internal intent ID |
| `eventType` | enum/string | Allowlisted event name |
| `eventVersion` | integer | Event contract version |
| `dedupeKey` | unique digest/string | Deterministic event idempotency key |
| `payload` | restricted JSON | Internal IDs, version and non-sensitive reason only; no URLs, credentials, paths or user-supplied raw metadata |
| `state` | enum | PENDING / CLAIMED / PUBLISHED / DEAD |
| `attemptCount` | integer | Bounded retry count |
| `availableAt`, `lockedAt`, `lockedBy` | timestamps/identifier | Retry scheduling and lease |
| `publishedAt`, `lastErrorCode`, `createdAt` | nullable timestamp/string | Operations evidence |

Constraints and dispatch:
- Unique `dedupeKey`; additionally unique `(aggregateType, aggregateId, eventType, eventVersion)` where one event of that version is permitted.
- Insert the event in the same transaction as the intent state transition and quota settlement.
- Dispatcher claims rows with a bounded lease and sends only the stable event ID/internal aggregate ID. It never accepts a client-supplied path or storage key.
- Consumer has a durable inbox/processed-event uniqueness guard keyed by event ID. Queue delivery is at-least-once; the consumer must be idempotent.
- Retry with exponential backoff and jitter, bounded attempts and dead-letter/manual recovery. A worker failure cannot silently change an intent to success.
- Reconciliation can re-publish pending rows and detect claimed rows whose lease expired.

## 4. Atomic transaction contracts

### 4.1 Create intent

One transaction must:
1. Re-read the session actor's User row; require exists, `isEmailVerified = true`, `isBanned = false`.
2. Resolve the actor's Channel by `ownerUserId = actor.id`; require `status = ACTIVE`. Ignore any client-supplied owner/channel ID.
3. Create or bind only a `DRAFT`/PRIVATE Video that belongs to that channel. If a `videoId` is accepted, query by both `videoId` and `channelId`; never fetch by video ID alone and then trust the client.
4. Validate normalized metadata and select an immutable server policy version.
5. Hash the idempotency key and calculate the request fingerprint. Same key + same fingerprint returns the existing intent without another draft, reservation or object. Same key + different fingerprint returns 409 without mutation.
6. Atomically check/increment byte-window reservation and account active-intent/transfer counters.
7. Insert UploadIntent, exact UploadPartPlan rows, UploadQuotaReservation and audit record.
8. Commit all writes together. No usable capability exists before commit.

### 4.2 Issue or refresh a capability

- Re-authenticate and re-check verified/non-banned account and active channel ownership.
- Load intent using `id + ownerUserId` and re-check the intent's channel/video binding.
- Require state RESERVED/ISSUED, not expired, no accepted/verified object, no terminal reservation and remaining re-issue budget.
- Return only capability scoped to the exact server-generated object/session/part, required headers and expiry.
- Never persist or log the URL/token. A refresh does not change intent, part plan, reservation or object key.
- **Do not issue S3 browser multipart URLs until the Section 7 byte-cap gate passes.**

### 4.3 Complete and verify

- Re-authenticate and owner-scope the intent query.
- Compare-and-set the expected active state to RECEIVED/VERIFYING; duplicate requests observe the current safe state.
- Server calls provider APIs itself to list/inspect the exact upload session/object. It does not trust browser-declared ETags, sizes or checksums.
- Require exact part-number set, exact part sizes, exact total bytes, supported checksums and immutable object version/generation. Reject missing, extra, repeated, unexpected or oversized parts.
- A mismatch rejects/quarantines the attempt; never promote the object to accepted source. If the storage provider has already accepted excess bytes, this is a detection control, not a pre-acceptance cost cap.
- In one transaction, pin verified bytes/checksum/version, transition intent to QUEUED, commit the quota reservation, write audit and insert `UPLOAD_SOURCE_VERIFIED` OutboxEvent. No queue call occurs inside the transaction.
- Outbox dispatch moves the intent to COMPLETED only when the dispatch acknowledgement is persisted, or records a recoverable dispatch state without reopening the upload. The Video stays PRIVATE/unpublished; media processing state is separate.

### 4.4 Cancel, expire, reject and fail

- State transition is a conditional update from an eligible active state. Only the transaction that wins the transition may settle the reservation and decrement active counters.
- Write cleanup request/outbox event in the same transaction; aborting provider multipart session/deleting quarantine data happens asynchronously and idempotently.
- Repeated cancellation, expiry sweeps or cleanup retries are no-ops for quota once reservation is terminal.
- A legal hold or retention exception must be separately authorized and audited; it must not leave active upload quota reserved indefinitely.
- If cancellation races completion, exactly one conditional transition wins. If completion/verification already won, cancellation becomes a distinct authorized asset-deletion request; it must not roll back a verified source or its outbox event.

## 5. State machines

### UploadIntent

| State | Allowed next state | Meaning |
|---|---|---|
| RESERVED | ISSUED, CANCELLED, EXPIRED | Intent, draft and quota committed; no capability yet |
| ISSUED | RECEIVED, CANCELLED, EXPIRED, REJECTED | Capability issued; transfer may still be incomplete |
| RECEIVED | VERIFYING, REJECTED, EXPIRED | Provider object/session observed, not trusted |
| VERIFYING | QUEUED, REJECTED, FAILED | Server independently verifies final object |
| QUEUED | COMPLETED, FAILED | Verified source + durable outbox committed; queue handoff pending/being reconciled |
| COMPLETED | terminal | Upload transfer and durable processing handoff completed; processing continues separately |
| CANCELLED, EXPIRED, REJECTED, FAILED | terminal | Attempt closed; reservation released unless already committed |

Every transition uses compare-and-set on current state, expected version/timestamp and expiry. No terminal state reopens. A retry requiring new bytes creates a new intent and quarantine key, with an explicit relationship to the previous attempt.

### UploadQuotaReservation

`RESERVED → COMMITTED` only on accepted exact-size source verification, or `RESERVED → RELEASED` on terminal abandonment/rejection/failure. `COMMITTED` and `RELEASED` never transition again.

### OutboxEvent

`PENDING → CLAIMED → PUBLISHED`; a lease timeout returns a claim to retryable state. Exhausted retries go to `DEAD` with alert/manual replay. A replay reuses the same event ID/dedupe key.

## 6. Owner-bound authorization contract

Every user-facing upload action uses the authenticated server session as the only identity source. A role flag is not ownership.

| Action | Mandatory server checks | Safe denial |
|---|---|---|
| Create intent | Session exists; actor row exists, verified and not banned; actor-owned channel is ACTIVE; draft is on that channel; quotas/rates available | 401 signed out; 403 account/channel restriction; 409 quota/idempotency conflict |
| Get status | Intent selected by `id AND ownerUserId`; channel still belongs to actor and is ACTIVE; response is a safe projection | 404 for missing or other-owner ID (avoid existence oracle) |
| Issue/refresh capability | Same actor/account/channel checks; owner-bound intent; active/non-expired state; no verified object; retry and capability rate limits | 404 cross-tenant; 409 terminal/expired; 429 rate limited |
| Complete | Same checks; exact owner-bound intent; provider session read only from DB; independent object verification; CAS transition | 404 cross-tenant; 409 already terminal/mismatched state |
| Cancel | Same checks; owner-bound intent; eligible state; CAS transition and exactly-once quota release | 404 cross-tenant; 409 completion already won |

Additional rules:
- Never accept `ownerUserId`, `channelId`, `storageObjectKey`, `providerUploadId`, `state`, quota fields, part count, part lengths, object version or verified checksum as client authority.
- If a `videoId` is included, resolve it with both ID and the server-resolved channel ID, and require an editable draft/private state. Do not authorize based on a submitted channel ID.
- ADMIN and SUPERADMIN do not bypass creator ownership. They may act on another creator's upload only through a future, separate audited moderation/support workflow with explicit reason and scoped permission; that is not an upload API shortcut.
- Recheck ban, verification, channel status and ownership on every action, not just at intent creation.
- Same-origin/CSRF protection, JSON-only bounded request bodies, per-user and per-network rate limits remain mandatory.
- Return no signed URL, storage object key, provider upload ID, raw provider payload, other creator metadata or secret in status/API errors.
- Logging and traces redact capability query strings, authorization headers, checksums where sensitive, raw filenames and provider error payloads.

## 7. Multipart byte-cap threat cases and mandatory no-go

### Immutable planning example

For the provisional 4 GiB source ceiling and 64 MiB target part size, a 4 GiB declaration yields exactly 64 parts of 64 MiB. For arbitrary smaller declared sizes, the server calculates contiguous part numbers and an exact final remainder. The sum must equal `declaredBytes`.

This manifest protects logical completion from missing/extra parts and size mismatch. It does **not** establish that the storage edge rejects a larger request body for a signed part URL before receiving/billing the bytes.

### Threat cases

| Case | Attack or failure | Required server result | What it does not prove |
|---|---|---|---|
| Declared size above policy | Client requests more than max bytes | Deny before creating intent or quota reservation | No storage action |
| Declared size under-reports actual file | Client sends larger bytes than declaration | Storage must reject before accepting excess; otherwise gateway must stop at hard byte count | Final object rejection alone is insufficient |
| Oversized individual part | Valid part number but body exceeds expectedBytes | Provider/gateway rejects before accepting excess bytes | Post-upload `ListParts` check only detects after cost |
| Extra part number | Uploads part number beyond planned count | Completion rejects; capabilities must never be minted for it | Provider may already have accepted bytes if URL scope allows |
| Duplicate part number overwrite | Replays a still-valid URL to replace same part number | Finalization pins exact latest observed part checksum/version; stale completion cannot win | URL replay is possible until expiry; do not assume one-use |
| Short or missing part | Part omitted or smaller than exact expectedBytes | Completion rejects and no quota commit/job event occurs | Does not undo bytes already accepted |
| Reordered/forged completion list | Client supplies arbitrary ETags/part order | Server gets provider part list and constructs completion request itself | Browser input is never trusted |
| Cross-intent uploadId/key | Reuses upload ID or key across another intent | Provider key/session and owner-bound row must match; deny without provider mutation | Random IDs alone do not authorize |
| Multipart session replay after cancel/expiry | Uses old part URL/session after closure | Abort session; reject completion; object stays quarantined and cleanup is retried | Already-issued presigned URL may remain usable until expiry/abort |
| Concurrent completion/cancel | Two requests race on one intent | Exactly one CAS transition wins; one reservation settlement and one outbox event | DB transaction and unique constraints are required |
| Completion before final part visibility | Lists parts too early | Keep RECEIVED/VERIFYING or retry safely; do not accept incomplete set | No partial object may be marked complete |
| Checksum mismatch / multipart ETag confusion | Treats ETag as full SHA-256 | Verify provider checksum semantics or independently hash exact final object | ETag is not assumed to be a whole-object cryptographic checksum |
| Object overwrite after verification | Replays capability to mutate accepted bytes | Pin immutable version/generation or copy to immutable accepted key; workers read pinned identity only | Versioning alone must be tested with provider-specific read behavior |

### Gate

**S3 browser multipart is NO-GO unless a proof-of-concept demonstrates, with a real browser request, that each presigned part request is rejected by S3 before it accepts more than that part's exact reserved byte count.** The proof must include:
- request-signing details and exact signed headers;
- a browser upload of a deliberately oversized part;
- S3 rejection before the excess body is stored/accepted (not merely a later completion rejection);
- retry/overwrite and expiry behaviour;
- the measured stored bytes and request/billing consequences;
- immutable final object version/checksum verification.

AWS's documented `UploadPart` interface includes a `Content-Length` request header, while browser JavaScript cannot set the forbidden `Content-Length` header directly. A presigned URL is reusable until its expiry and should be treated as a bearer capability. Do not infer hard size enforcement from the API field, a fixed client-side Blob slice or a final `ListParts` comparison.

**Fallback order if the gate fails:**
1. trusted upload gateway that streams bytes with a hard per-intent/per-part counter and aborts upstream immediately at the cap, with bounded memory/backpressure and authenticated owner-bound session;
2. a provider-native upload policy that demonstrably applies a hard byte-range condition before accepting file bytes;
3. re-evaluate the provider/architecture.

S3 POST `content-length-range` may be suitable for a non-resumable single POST flow, but it does not by itself provide the desired resumable multipart transfer. Do not silently switch semantics or claim resumability without a separate proof.

## 8. Design-level acceptance test matrix

These cases are acceptance requirements for future pure service/transaction tests and provider integration tests. They are not represented as executed tests in Phase 3.3.

| Test ID | Scenario | Expected result / invariant |
|---|---|---|
| AUTH-01 | No session | 401; no intent, quota or provider call |
| AUTH-02 | Missing, unverified or banned user | Deny; no intent/quota/provider call |
| AUTH-03 | No channel or suspended/closed channel | Deny; no intent/quota/provider call |
| AUTH-04 | User A requests User B's channel/video/intent | Safe 404/403; no storage/provider call |
| AUTH-05 | ADMIN attempts to use another creator's intent | Deny under ordinary owner API |
| AUTH-06 | Client forges owner/channel/object/provider/state/quota fields | Strict validation rejects; persisted values remain server-owned |
| AUTH-07 | Channel/video relation mismatch | Deny before draft/intent/usage write |
| IDEM-01 | Same owner/key/fingerprint repeated sequentially | Same intent; one draft/reservation/object key |
| IDEM-02 | Same owner/key with different fingerprint | 409; original intent unchanged |
| IDEM-03 | Concurrent same-key creates | One committed intent/reservation; loser resolves to same intent or retry-safe conflict |
| QUOTA-01 | Reservation exactly at remaining byte limit | Accepted once |
| QUOTA-02 | Reservation exceeds remaining quota by one byte | Denied; counters unchanged |
| QUOTA-03 | Parallel requests compete for last quota bytes | At most one wins; counters never exceed limit |
| QUOTA-04 | Repeated cancel/expiry/reject settlement | One release only; counters non-negative |
| QUOTA-05 | Intent crosses quota-window boundary | Release/commit affects original stored window |
| PART-01 | Planned parts sum to declared bytes | Plan accepted; contiguous numbers only |
| PART-02 | Zero/negative/overflow size, zero part, >provider part limit | Reject before intent/capability |
| PART-03 | Missing, extra, wrong-sized or reordered part | Completion denied; no quota commit/outbox |
| PART-04 | Oversized part request at provider edge | Provider/gateway rejects before excess bytes accepted; otherwise provider integration gate FAIL |
| PART-05 | Replayed same-part URL/changed part body | Final exact provider part/checksum observed; stale completion cannot pin prior version |
| PART-06 | Client supplies forged ETag/checksum/complete list | Ignored; server derives provider metadata |
| PART-07 | Upload URL/session replay after cancel/expiry | Completion denied; abort/cleanup retried; no second reservation |
| STATE-01 | Complete invoked twice | One transition, one quota commit, one outbox event |
| STATE-02 | Cancel races complete | One winner; exactly one settlement and allowed event |
| STATE-03 | Expiry sweeper races capability refresh | One state transition; no post-expiry capability |
| STATE-04 | Terminal intent re-open attempt | Denied; new bytes require new intent |
| OUTBOX-01 | DB commit succeeds, queue send fails | Pending outbox retries; no lost job |
| OUTBOX-02 | Queue accepted, dispatcher crashes before mark-published | Same event ID redelivered; consumer processes once |
| OUTBOX-03 | Duplicate/poison event | Idempotent consumer; bounded retry and dead-letter alert |
| PRIV-01 | API status or logs contain capability/key/provider ID | Test fails; sensitive values absent/redacted |
| PRIV-02 | Upload/processing state tries to publish | Video remains PRIVATE; `publishedAt` remains null |

Future provider integration must additionally prove actual byte cap, private ACL, CORS, upload abort, checksum/version semantics, retention/deletion and cleanup. Mock-only tests cannot satisfy provider proof.

## 9. Operational and recovery invariants

- One account cannot exceed its configured unfinished-intent, active-transfer or daily-byte quota under simultaneous requests.
- Reconciliation derives expected counters from reservation rows and detects drift; it does not silently rewrite unexplained data without an audit event.
- Expiry/cancellation aborts multipart sessions and removes orphan quarantine objects through retryable outbox events.
- Every event has correlation IDs for intent, video and attempt; no bearer URL or secret enters events.
- Outbox lease expiry and retry are safe after process restart.
- Processing workers receive internal identifiers only and look up the immutable object key/version from trusted database state.
- Source is not public, READY is not publication, and a technically processed asset remains PRIVATE until the distinct Trust & Safety and publication workflow permits release.

## 10. Phase 3.3 acceptance record

- [x] Logical UploadIntent fields and immutable owner/channel/video bindings specified.
- [x] Unique keys, indexes, state transitions and idempotency contract specified.
- [x] Multipart part-plan records and exact arithmetic invariants specified.
- [x] Quota reservation, commit/release and concurrent-counter invariants specified.
- [x] Transactional outbox schema, dispatch, retry and consumer idempotency specified.
- [x] Owner-bound authorization contract defined for create, status, capability, completion and cancellation.
- [x] Admin non-bypass, verified/non-banned user, active channel, cross-tenant and CSRF/rate-limit requirements specified.
- [x] Multipart abuse scenarios and design-level acceptance tests documented.
- [x] S3 browser multipart byte-cap limitation called out as an explicit no-go gate; trusted gateway/provider-policy fallback defined.
- [x] No Prisma schema, migration, database provisioning, API route, storage account, provider, secret, upload, worker or Production capability created.

**Phase 3.3 exit: DESIGN PASS.** Logical contracts and test requirements are complete. **Implementation remains blocked** by the absent dedicated NexaFilm database and separate migration approval. Browser multipart also remains blocked until provider-edge byte enforcement is proven or a trusted gateway is selected and reviewed.

**Next single task:** Phase 3.4 — implement metadata-only UploadIntent creation, idempotency, owner authorization, atomic quota reservation and transactional outbox against the dedicated NexaFilm database, but only after that database is provisioned and its use/migration is separately approved. Until then, do not implement or enable the endpoint.

## 11. References

- Phase 3.1 threat model: `docs/UPLOAD_INTENT_SECURITY_DESIGN.md`.
- Phase 3.2 provider evaluation and policy proposals: `docs/UPLOAD_PROVIDER_EVALUATION.md`.
- AWS S3 `UploadPart` API: https://docs.aws.amazon.com/AmazonS3/latest/API/API_UploadPart.html
- AWS S3 presigned URL behavior, expiry and reuse: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
- AWS SDK JavaScript presign note on `ContentLength` and browser POST support: https://docs.aws.amazon.com/AWSJavaScriptSDK/latest/AWS/S3.html
- AWS S3 multipart limits/workflow and abort: https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html
- AWS S3 POST policy `content-length-range`: https://docs.aws.amazon.com/AmazonS3/latest/developerguide/sigv4-HTTPPOSTConstructPolicy.html

External source behavior and actual browser/proxy behavior must be proven in a provider-specific test environment before enabling transfer. No implementation approval is inferred from this design checkpoint.
