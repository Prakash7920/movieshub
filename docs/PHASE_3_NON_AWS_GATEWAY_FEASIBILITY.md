# NexaFilm Phase 3 — Non-AWS streaming gateway feasibility

**Review date:** 2026-12-05 (Asia/Kolkata)  
**Status:** Feasibility review PASS; local Worker + R2 simulation proof PASS; remote edge/provider proof NOT RUN  
**Candidate:** Cloudflare Workers + R2 multipart, with the Worker acting as the trusted upload gateway  
**Decision:** The Worker-side stream contract passes against Wrangler/Miniflare local R2 simulation. This candidate is still not selected for production and is not approved for account activation, R2 subscription/billing, remote bucket binding, Worker deployment or real creator uploads.

## Why this review exists

AWS provider-edge proof remains blocked by an explicit Organizations SCP. The user reports that an AWS Support request has been submitted about the separate customer-verification name mismatch. That support request does not, by itself, change the SCP. Keep AWS S3 proof NO-GO until the SCP owner authorizes an isolated proof environment.

This review evaluates an independent path without changing the current NexaFilm app, database, AWS account or upload state.

## Candidate: 64 MiB part requests through a Cloudflare Worker into R2 multipart

The important design is **not** to send one 4 GiB request through the Worker. Instead, the browser sends one bounded 64 MiB part per request to a Worker. The Worker authenticates and authorizes each part, counts actual streamed bytes, and writes through a server-controlled R2 multipart upload.

For the currently proposed 4 GiB maximum source:
- 4 GiB = 4,294,967,296 bytes.
- 64 MiB = 67,108,864 bytes.
- 4 GiB / 64 MiB = exactly 64 parts.
- Smaller sources use a server-calculated part count and exact final remainder.

### Documented fit

1. Cloudflare documents a maximum incoming Worker request body of 100 MB on Free and Pro zones, 200 MB on Business and up to 5 GB on Enterprise. A 64 MiB request is below the documented 100 MB Free/Pro limit. The limit is based on the zone plan, not the Workers plan. Do not design a single 4 GiB Worker request; that would require the much higher Enterprise upload-size allowance.
2. R2 supports multipart object uploads for large files; each non-final part must be at least 5 MiB and parts may be up to 5 GiB. R2 supports up to 10,000 parts. A 64 MiB part is within the documented part range.
3. The Workers R2 API supports `createMultipartUpload`, `uploadPart`, `complete` and `abort`. A stream passed to `uploadPart` must have a known length.
4. Cloudflare's `FixedLengthStream(expectedPartBytes)` makes the stream length known and errors when too many or too few bytes pass through it. This is the proposed enforcement primitive, not yet a proof that all incoming edge bytes are stopped or that R2 has no residual part after errors.
5. Cloudflare recommends using streams rather than buffering large request bodies; Workers have a 128 MB memory limit. The gateway must never call `arrayBuffer()`, `blob()`, `text()` or otherwise buffer an entire part/video.
6. R2 incomplete multipart uploads are automatically aborted after 7 days by default, but the application must explicitly abort on cancellation, expiry, mismatch and error; lifecycle cleanup is only a backstop.
7. Cloudflare Workers Free has 100,000 requests/day and 10 ms CPU per request; Workers Paid has a 5-minute CPU allowance per request. The HTTP upload duration is not the same as CPU time. The local proof must measure CPU use of the byte-counting path. Do not enable a paid plan until the usage/cost requirement is known.
8. R2 pricing currently lists 10 GB-month storage, 1 million Class A operations and 10 million Class B operations as included monthly usage; standard storage beyond included usage is $0.015/GB-month and R2 egress is free. This is not a total cost estimate: Workers compute, request volume, media processing, CDN, data operations and any required plan still need a workload model. R2 requires adding an R2 subscription in Cloudflare billing, so no R2 activation is part of this checkpoint.

## Candidate risks and unresolved questions

- The incoming Worker request limit is a platform-level cap. It does not by itself prove the application stops reading at exactly the reserved part length.
- Each part must be bound to a server-created UploadIntent, owner, draft/video, generated object key, multipart upload ID, exact part number and exact expected byte count. The browser must not choose or alter the storage key, upload ID, policy maximum or part plan.
- `Content-Length` is an admission hint only. The Worker must count actual body bytes and pipe through a FixedLengthStream sized from the server's reservation. Missing/altered length must never widen the byte cap.
- A failed part must not be included in the completion manifest. On a stream error, overflow, underrun, disconnect or cancellation, abort the multipart upload and release quota exactly once. Verify with R2 state whether an invalid part left any stored bytes before the upload is aborted.
- R2 documents a per-object-key concurrent-write rate limit. Confirm whether this constrains parallel multipart UploadPart calls for the same upload/key. Do not assume parallelism is safe until this behavior is measured.
- Worker/R2 local emulation can validate our application stream logic, but cannot prove Cloudflare's public edge ingress behavior, production plan enforcement or live R2 persistence semantics.

## Alternatives screened

### Railway — not selected for large creator uploads

Railway documents that request bodies must finish uploading within 5 minutes. A 4 GiB source would need to average at least 13.65 MiB/s throughout the upload to finish inside that limit. This is a poor default for creator uploads on variable mobile networks. Railway also documents a 15-minute maximum for HTTP requests only while data keeps transferring; this does not override the separate 5-minute request-body upload limit.

### Cloudflare Worker direct single-request 4 GiB — rejected

Free/Pro Worker ingress is limited to 100 MB and Business to 200 MB. Enterprise can raise the limit up to 5 GB, but this would add an Enterprise plan dependency for a single request. Use bounded 64 MiB parts instead as the candidate path; still require live edge proof before production.

## Local Worker + R2 simulation proof — PASS (2026-12-05)

**Exact source commit:** `c25ad4824e4cdffe1a8bc94d4258c11b0ccb474a`  
**Environment:** isolated Vercel Sandbox `nexafilm-r2-local-proof-retry-20261205` (sin1), Node.js v24.23.0, npm 11.21.3, Wrangler 4.171.0, TypeScript 5.9.3, `@cloudflare/workers-types` 5.20261203.1 and `@noble/hashes` 2.4.0.  
**Commands:** `npm run typecheck` PASS; `npm test` PASS (exit code 0; 21 proof checks).

The fixture is isolated at `tests/fixtures/cloudflare-r2-local`; it is not imported by `app/` and does not modify the existing NexaFilm UploadIntent APIs or database. Wrangler's startup output explicitly reported the R2 binding as **local**. The configuration has no account ID, no remote R2 binding, and no public Worker route. Tests use loopback-only requests to `wrangler dev --local`.

**Verified behaviors (21 checks):**

1. Owner/intent-bound capability rejected before R2 part write when used against another owner's intent.
2. Capability bound to its issued part number.
3. Expired capability rejected before R2 part write.
4. Forged/mismatched Content-Length rejected before storage write.
5. Exact Content-Length accepted with actual-byte counting.
6. A metadata-only 4 GiB plan accepted as 64 × 64 MiB parts; no 4 GiB payload was transferred.
7. A 4 GiB − 1 byte plan accepted with 63 full parts and an exact 64 MiB − 1 byte final part.
8. Part-plan total mismatch rejected before multipart creation.
9. Exact 64 MiB chunked body without Content-Length accepted.
10. Local R2 provider-returned ETag preserved as an opaque value and bound to the completion manifest.
11. Streaming SHA-256 computed inside the Worker matches an independent hash of the test payload.
12. Completion manifest with substituted SHA-256 rejected.
13. Completion manifest with substituted ETag rejected.
14. Completed local R2 object's HEAD size equals the reserved size.
15. Replayed one-time part capability rejected.
16. Concurrent reuse of the same part capability rejected while the first part write is in flight.
17. 64 MiB + 1 byte rejected; multipart aborted once; no completed object.
18. 64 MiB − 1 byte rejected; multipart aborted once; no completed object.
19. Client disconnect during streaming aborts multipart once; no completed object.
20. Worker source contains no whole-request buffering calls (`arrayBuffer`, `blob`, `text`).
21. Wrangler config contains no remote R2 binding.

**Important emulator limitation:** Miniflare's local R2 `etag` is treated as opaque; this test does not claim it matches deployed R2's ETag encoding or proves an R2 MD5 checksum. Integrity in this local proof is provided by the Worker's streaming SHA-256 and exact manifest binding. Remote R2 behavior still requires separate validation.

**Cleanup:** the test finalizer deletes completed synthetic objects and aborts remaining multipart uploads. The Wrangler/Workerd process group was confirmed stopped; the local `.wrangler/proof-state` directory was removed; no tracked or untracked source changes remained in the isolated sandbox checkout.

**What this PASS proves:** the Worker code enforces the server-reserved byte length in the local streaming path, binds one-time part capabilities, computes and checks a streaming SHA-256, validates the exact server-issued part manifest, and cleans up incomplete local multipart operations under the covered tests.

**What this PASS does not prove:** public Cloudflare edge ingress termination, remote R2 multipart persistence/ETag semantics, production plan/request enforcement, real network disconnect behavior at the Cloudflare edge, browser/mobile interoperability, durable multi-instance intent locking, live quota settlement, production IAM/account controls, or cost under real traffic. The in-memory intent state is test scaffolding only. No creator upload capability may be issued on this evidence alone.

## Remote Cloudflare proof approval and cost/decommission plan — PREPARED (2026-12-05)

The documentation-only approval plan is recorded in [docs/PHASE_3_CLOUDFLARE_REMOTE_PROOF_APPROVAL.md](./PHASE_3_CLOUDFLARE_REMOTE_PROOF_APPROVAL.md).

- Proposed target: a dedicated isolated Cloudflare account labelled `NexaFilm Remote Proof Sandbox`; the exact Account ID is **not available and remains a mandatory approval blocker**. A Cloudflare zone is not required by this plan: use only a temporary `workers.dev` route, with no custom domain, DNS record or zone change.
- R2 requires a subscription checkout. The proposal is one private Standard bucket, a best-effort `apac` location hint (not an India residency guarantee), and one 8 MiB synthetic multipart success plus one-byte-over and one-byte-under failure attempts.
- The proposal budgets no more than 20 Class A and 10 Class B R2 operations, 20 Worker invocations and 24 MiB of total synthetic request bytes. Creator data, NexaFilm identity/database integration and public upload paths are excluded.
- Workers Paid starts at $5/month and is proposed for one billing period to avoid the Free plan's 10 ms CPU limit. The proposed operational budget is USD $15 before tax/conversion. R2 free monthly allowance is expected to cover the isolated test, but the USD $15 figure is **not a guaranteed invoice cap**: Cloudflare does not currently apply Workers spending limits to R2, and spend limits are not a guaranteed maximum invoice.
- Persistent Worker Logs/Traces and R2 Data Access Logs are to remain disabled; sanitized local evidence retention is 30 days. Cloudflare account Audit Logs have provider-managed 18-month retention.
- Teardown includes aborting multipart sessions, deleting the synthetic object/bucket and Worker/route, revoking temporary credentials, and cancelling/downgrading paid subscriptions before renewal.

**Decision: PLAN PREPARED; REMOTE EXECUTION NOT APPROVED / NO-GO.** The exact Cloudflare Account ID, unused R2 allowance, `workers.dev` availability, billing terms and all approval items must be verified and explicitly approved by the account owner before any account or billing action. Do not activate R2 billing, create a bucket, add a remote binding, deploy a Worker, change a zone, connect NexaFilm or transfer real media. AWS customer-verification support remains awaiting response; the Organization SCP restriction remains independently unresolved. AWS S3 provider-edge proof and creator uploads remain NO-GO.

**Next single task:** obtain explicit approval of the exact remote Cloudflare plan after the account owner identifies the dedicated Cloudflare Account ID and accepts the USD $15 pre-tax operational budget, recurring-plan timing and non-guaranteed R2 invoice-cap limitation. No provider resources may be created before that approval.

## Official references reviewed on 2026-12-05

- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare R2 upload methods and multipart limits: https://developers.cloudflare.com/r2/objects/upload-objects/
- Cloudflare R2 Workers API (known-length streams, multipart operations): https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
- Cloudflare FixedLengthStream: https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/
- Cloudflare Workers streams and memory: https://developers.cloudflare.com/workers/runtime-apis/streams/
- Cloudflare R2 limits: https://developers.cloudflare.com/r2/platform/limits/
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Cloudflare local R2 simulation: https://developers.cloudflare.com/r2/get-started/workers-api/
- Railway public networking specifications: https://docs.railway.com/networking/public-networking/specs-and-limits
