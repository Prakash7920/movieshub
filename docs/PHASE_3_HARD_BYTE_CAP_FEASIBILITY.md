# NexaFilm — Phase 3 Hard Byte-Cap Feasibility

**Checkpoint:** Phase 3 — hard byte-cap feasibility review and proof plan  
**Review date:** 2026-12-02 (Asia/Kolkata)  
**Status:** DESIGN + TEST PLAN PASS; provider-edge runtime proof NOT PERFORMED  
**Decision:** Direct browser multipart transfer remains NO-GO until a provider test proves that the exact part-size ceiling is enforced before excess bytes are accepted. Use provider-enforced limits where possible; use a trusted streaming gateway if they cannot be proven.  
**Scope:** Documentation and test design only. No provider account, bucket, secret, paid resource, migration, upload capability, byte transfer, worker or Production change.

## 1. Objective and policy baseline

The current metadata policy proposes a maximum source of 4 GiB (4,294,967,296 bytes), 64 MiB target parts and up to 64 planned parts. For a 4 GiB object, 64 × 64 MiB equals exactly 4 GiB; smaller objects require a server-computed count and exact final remainder.

Browser-declared file size is untrusted. The receiving provider or trusted gateway must enforce actual bytes. A final HEAD/size check alone is not acceptable because oversized bytes may already have been stored and billed.

A path passes only when the server binds one owner, private draft, immutable generated object and exact byte ceiling; enforces the cap at the receiving edge; prevents over-cap persistence under altered/missing Content-Length and alternate framing; aborts incomplete work on failure; releases quota exactly once; and independently verifies exact size, checksum and immutable object version before accepting the source.

## 2. Evidence review

### 2.1 S3 browser POST policy — credible one-shot candidate, not yet a hard-cap proof

AWS POST policies support a content-length-range condition for the uploaded content. A per-intent policy can set minimum and maximum to the server-reserved byte count and bind the exact generated key, fields and expiry. AWS describes POST Object as a browser form-based alternative to PUT and says S3 does not store partial objects for this operation.

AWS documents a 5 GB single-operation PUT ceiling; the provisional 4 GiB source limit is below that ceiling. However, the POST API page reviewed here does not itself state the exact POST maximum, so the 4 GiB boundary still needs confirmation in the provider test.

Important limitations:

- POST is one object request, not the resumable pause/retry-by-part flow of multipart.
- The content-length-range policy establishes an object-size condition, but the reviewed documentation does not explicitly prove that an over-limit browser body is terminated before all excess bytes are transmitted.
- AWS documents HTTP 100-continue as a mechanism to avoid sending a body when rejection is based on request headers. That does not prove early termination for a policy condition carried inside the POST form.
- AWS requires the file field to be last in the form. The test must use a real browser and the documented field order.

**Finding:** a strong candidate for exact object-size admission if one-shot upload is acceptable. It does not yet pass the pre-acceptance byte gate on documentation alone.

### 2.2 S3 multipart — resumability available; exact signed part limit unproven

AWS multipart supports independent part upload, retries, pause/resume, completion and abort. AWS documents 5 MiB to 5 GiB part sizes (the last part may be smaller), up to 10,000 parts and a 48.8 TiB maximum object. UploadPart includes a required Content-Length request field.

Those provider limits are much larger than NexaFilm's planned 64 MiB per part and 4 GiB per object. The completion manifest is not a byte-cap control: by completion time, excessive parts may already have been accepted and stored.

The hypothesis to test is whether a presigned UploadPart URL can include Content-Length in the SigV4 signed headers, binding that URL to the exact server-planned part size. The reviewed AWS API pages do not establish:

- Whether the selected SDK/presigner includes content-length in X-Amz-SignedHeaders.
- Whether browser Fetch/XHR sends the automatically calculated length expected by that signature.
- Whether altered, missing or alternate-framed request bodies are denied before excess bytes are accepted.
- Whether a one-byte-over body is rejected without storing an oversized part.

**Finding:** direct browser multipart remains NO-GO until this is proven with a real browser and hostile raw HTTP clients. A completion-size check alone is an automatic FAIL.

### 2.3 Trusted streaming gateway — fallback architecture

If the S3 edge cannot enforce the exact part size, a separate gateway can count actual request bytes while receiving the stream:

1. NexaFilm authenticates the creator, checks channel/draft ownership and quota, and issues a short-lived session bound to one intent, owner, generated object, exact expected bytes, policy maximum, expiry and nonce.
2. The gateway validates that session and accepts a raw byte stream. A mismatched Content-Length can be rejected early, but the gateway must count actual bytes regardless; Content-Length is only a hint.
3. The gateway enforces maxAcceptedBytes = min(intent.declaredBytes, policy.maximumSourceBytes), applies backpressure and forwards only bounded complete parts to private storage. It never buffers an entire video in memory.
4. On the first byte beyond the bound, the gateway stops reading and aborts incomplete multipart storage. Persisted partial bytes must never exceed the reserved ceiling.
5. If the stream ends before the exact expected size, or the client disconnects, the gateway aborts. Reissue is owner-authorized and must not widen the cap or change the object key.
6. Completion is separate and requires exact size, checksum and immutable version verification.

The service also needs per-owner concurrency and daily-byte limits, per-user/network rates, idle and absolute timeouts, cancellation propagation, bounded memory/disk, redacted logs and reconciliation. CORS is not authorization. The gateway receives a narrow storage IAM role; it does not expose AWS credentials.

**Deployment constraint:** do not proxy 4 GiB bodies through the current Vercel Function path. Current Vercel documentation states a 4.5 MB default Function request-body limit and a 20 MiB Public Beta opt-in requiring Fluid Compute and Performance (4 GB) memory on Pro/Enterprise. Even the beta is far below 4 GiB. Keep Vercel for authentication, intent and control-plane APIs; any gateway must be a separate streaming service near the private bucket.

**Finding:** a trusted gateway can enforce a measured byte counter by design, but adds compute, bandwidth, scaling, IAM, reliability and operational costs. This document does not approve its deployment.

## 3. Decision matrix

| Candidate | Size policy | Resumable | Evidence of pre-acceptance excess-byte control | Decision |
|---|---|---|---|---|
| S3 POST policy | Documented content-length-range; exact-size policy can be tested | No | Early body termination not established by reviewed docs | Test as one-shot alternative |
| S3 multipart | UploadPart requires Content-Length; exact signing is a hypothesis | Yes | Not proven until signature/browser/raw-client tests pass | **NO-GO pending proof** |
| Dedicated streaming gateway | Actual-byte counter against server-reserved limit | Yes, with server-managed part state | Achievable by design; overflow/abort must be demonstrated | Fallback |
| Vercel Function ingress | 4.5 MB default; 20 MiB opt-in beta | Not suitable at 4 GiB | Below planned file size | **Reject for this use** |

## 4. Provider proof plan — no resources created by this document

After separate user approval, use a disposable private S3 test bucket in the proposed Mumbai region, Block Public Access, default encryption, versioning, restricted test IAM, and automatic incomplete-multipart abort lifecycle. Use small synthetic files only; do not use creator content.

### 4.1 Multipart exact-length proof

Use an 8 MiB test part (above S3's 5 MiB non-final minimum). Generate the presigned part URL server-side with exact Content-Length in signed headers, if supported.

| ID | Test | Required result |
|---|---|---|
| MP-01 | Real browser sends exactly 8 MiB | One 8 MiB part accepted; record ETag/checksum |
| MP-02 | Same capability sends 8 MiB + 1 byte | Rejected; no accepted part larger than 8 MiB; no completed object |
| MP-03 | Send 8 MiB − 1 byte | Rejected or safely incomplete; cannot complete as an accepted object |
| MP-04 | Omit/alter length or signature header with raw HTTP client | Rejected before oversized bytes are accepted |
| MP-05 | Try chunked/HTTP2 framing and mismatched HTTP/1.1 length | Rejected; actual accepted bytes stay within part cap |
| MP-06 | Change signed part number or upload ID | Signature denied; cannot write another part/object |
| MP-07 | Replay a part URL or replace a part | Bounded behavior; final manifest pins server-selected ETags/checksums |
| MP-08 | Use capability after expiry | Denied |
| MP-09 | Complete exact planned parts | Provider object size equals reserved bytes exactly |
| MP-10 | Add unissued part number | Denied or excluded; unexpected manifest cannot complete |
| MP-11 | Abort after partial parts | No completed object; uploaded parts removed; lifecycle is backstop |
| MP-12 | Race upload and cancel | No quota overrun, stale completion or double release |

Automatic FAIL: presigner omits Content-Length from signed headers; browser cannot satisfy it; a one-byte-over request stores an oversized part; an unissued part can be completed; or abort leaves unbounded storage.

The 8 MiB test proves the signing mechanism only. Before release, run a controlled full-policy test across the planned 64-part layout, including exact final remainder and full-object size/checksum/version verification.

### 4.2 S3 POST-policy alternative

Generate a short-lived signed POST policy for one server-generated key with content-length-range minimum and maximum equal to the reserved file size, plus exact content type, metadata and expiry conditions.

Test exact-size, one-byte-under, one-byte-over, expired policy, changed key/fields, wrong content type, replay, concurrent writes and private/version behavior. Record whether the over-limit browser body is rejected before full transmission, whether an object is created, and the authenticated server-side HEAD size. Verify the 4 GiB maximum separately under an approved bounded plan. Explicitly assess the loss of resume/retry-by-part for creator mobile networks.

### 4.3 Gateway proof alternative

Start with a local deterministic harness that does not contact AWS. Test correct Content-Length, forged smaller/larger values, no Content-Length, chunked bodies, one-byte overflow/underrun, disconnect, idle timeout, cancellation and parallel sessions. Assert actual counted bytes and maximum persisted sink bytes never exceed the reserved bound, and abort occurs once.

Only after local tests pass should an isolated gateway staging test be considered. It must verify backpressure, storage abort, bounded concurrency/memory/disk, session expiry/replay/owner binding, origin restrictions, region routing, observability and per-request cost.

## 5. Security acceptance

- [ ] Session identity and active channel owner are resolved server-side.
- [ ] One server-generated quarantine object is bound to one UploadIntent.
- [ ] Exact expected size and policy maximum are server-bound, never client-controlled.
- [ ] Browser receives only a narrow, short-lived, one-object/one-write capability or gateway session.
- [ ] No list/read/delete rights, AWS credentials, arbitrary object key or client-selected part plan.
- [ ] Exact boundary, +1, −1, wrong/missing length, alternate framing, replay and parallel tests pass.
- [ ] Provider-side object/part records prove no bytes over the bound are accepted or persisted.
- [ ] Overflow, underrun, cancellation, expiry and disconnect abort incomplete storage and release quota exactly once.
- [ ] Checksum and immutable version are independently verified.
- [ ] Private ACL, CORS, lifecycle cleanup, region/residency, log redaction and budget alerts are verified.

## 6. Checkpoint result and next gated action

**Result — DESIGN + TEST PLAN PASS; provider-edge proof pending.**

The research identifies two S3 candidates but does not establish pre-acceptance enforcement for the current browser multipart design. S3 POST policy is a credible one-shot exact-size candidate; signed Content-Length on multipart is a hypothesis requiring a real browser and hostile-client proof. A separate streaming gateway is the fallback. No upload capability or byte-transfer endpoint may be enabled on this design alone.

Do not change Prisma schema/database, configure provider secrets, create a bucket, buy a plan, deploy a gateway or perform a real upload until separately approved.

**Local in-process harness — PASS:** implementation and CI verification are recorded in `docs/ROADMAP.md` and `docs/PHASE_3_LOCAL_BYTE_CAP_HARNESS.md` (commit `6b2c64eb6324b15698ccd965561bb5f61cad83f4`, CI run #46924341933 SUCCESS). This does not establish HTTP/network or provider-edge enforcement.

**Local HTTP ingress harness — PASS:** the test-only loopback HTTP suite is implemented and CI-verified in commit `a7a99f099ecb715a510c8eafcef6e3590cc3e3cd` (CI #46926002331 SUCCESS). It validates local Node request-stream behavior only; it does not establish browser, public ingress, reverse-proxy or provider-edge enforcement.

**Local Worker + R2 simulation proof: PASS (2026-12-05).** The test-only fixture is recorded in `docs/PHASE_3_NON_AWS_GATEWAY_FEASIBILITY.md` and `tests/fixtures/cloudflare-r2-local/`; `npm run typecheck` and `npm test` passed, including 21 checks. Local Miniflare simulation is not public-edge or remote R2 proof. **Next single task:** prepare the isolated remote Cloudflare proof approval and cost/decommission plan for one small 8 MiB synthetic multipart test. Do not activate Cloudflare billing, create a remote bucket, enable remote R2 binding, deploy a Worker or enable creator upload bytes until the user explicitly approves that separate checkpoint. AWS remains paused pending the user's Support response; the Organization SCP must separately be reviewed and authorized.

## 7. Official references reviewed (2026-12-02)

- [AWS S3 POST Policy — content-length-range](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/sigv4-HTTPPOSTConstructPolicy.html)
- [AWS S3 POST Object — browser form, file-field order and no partial objects](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/RESTObjectPOST.html)
- [AWS S3 UploadPart API — Content-Length and part request](https://docs.aws.amazon.com/AmazonS3/latest/API/API_UploadPart.html)
- [AWS S3 multipart overview — pause/resume, parts, completion and abort](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
- [AWS S3 multipart limits](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html)
- [AWS S3 single-operation upload limit](https://docs.aws.amazon.com/AmazonS3/latest/userguide/upload-objects.html)
- [Vercel Function request-body limits](https://vercel.com/docs/functions/limitations)
- [Vercel 20 MiB request-body Public Beta](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib)
