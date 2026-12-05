# NexaFilm Phase 3 — Non-AWS streaming gateway feasibility

**Review date:** 2026-12-05 (Asia/Kolkata)  
**Status:** Feasibility review PASS; local runtime proof NOT YET RUN  
**Candidate:** Cloudflare Workers + R2 multipart, with the Worker acting as the trusted upload gateway  
**Decision:** Candidate for a test-only local proof. Not selected for production and not approved for account activation, billing, deployment or real uploads.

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

## Local-only proof plan (the next checkpoint)

Use a separate test-only Cloudflare Worker project or fixture with `wrangler dev` and local R2 simulation. Cloudflare documents that the default `wrangler dev` R2 binding uses local simulation and stores data under `.wrangler/state`; it does not affect a production bucket. Do not configure `remote: true`.

The local proof must include:
- Exact 64 MiB part: accepted exactly once with the returned checksum/ETag and size equal to 64 MiB.
- 64 MiB + 1 byte: rejected by FixedLengthStream/byte counter; no successful part record; no object completion; multipart abort occurs once.
- 64 MiB − 1 byte: incomplete part rejected; no completion; abort occurs once.
- Missing Content-Length / chunked stream: actual bytes remain authoritative; fixed-length enforcement still applies.
- Smaller/larger forged Content-Length, wrong part number, unissued part, wrong intent, wrong owner, wrong video/draft, expired session and altered token: rejected before opening a sink/part write.
- Replayed session nonce or completed/aborted session: rejected; no second quota reservation or release.
- Disconnect, cancellation, timeout and concurrent parts: no over-cap data, no duplicate quota settlement, and all failed work is aborted.
- Completion requires the exact server-issued part list and part checksums; verify final R2 object size equals the UploadIntent's reserved bytes. An incomplete upload cannot become visible as a completed object.
- Bounded memory: test with streamed fixtures and assert no whole-part or whole-video buffering.

**Local PASS means only application logic works with the local R2 simulation.** It does not approve a public Worker route or R2 production account, and it does not prove the public Cloudflare edge has accepted the policy. A separate, explicitly approved, small synthetic remote proof would still be required before enabling any creator upload bytes.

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
