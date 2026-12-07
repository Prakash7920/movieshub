# NexaFilm — Private Storage and Video Processing Provider Evaluation

**Checkpoint:** Phase 3.2 — provider and policy evaluation  
**Review date:** 2026-11-29  
**Decision:** PASS — preferred architecture selected provisionally; integration gates remain.  
**Scope:** Research and architecture choice only. No provider account, paid plan, bucket, secret, integration, upload route or deployment setting is created.

## 1. Executive decision

**Preferred candidate architecture:**

- **Canonical source and quarantine:** Amazon S3, proposed region ap-south-1 (Mumbai), private bucket, versioning and lifecycle controls. Browser access is only through server-issued presigned requests; the exact source file stays under NexaFilm's control.
- **Video processing and adaptive delivery:** Mux Video Basic for on-demand media. After NexaFilm independently verifies the private source, the server gives Mux a short-lived, object-specific S3 read URL as the asset input.

This two-provider design separates original-file custody from managed transcoding and playback. Mux's Asset API accepts a source URL; the S3 object can remain private and be exposed only to the Mux fetch operation through a time-limited signed GET. The bucket is never made public.

**Conditional selection, not approval to buy or integrate.** Before implementation, prove (a) S3 multipart can enforce the reserved total byte count with a fixed server-planned part layout and completion checks, and (b) Mux can ingest the chosen maximum source size/format from a private signed URL within its expiry. Confirm residency, DPA/retention, account terms and AWS cross-provider transfer cost. If either gate fails, re-evaluate Cloudflare Stream or AWS MediaConvert.

### Why this design

1. The original upload remains available for creator recovery, reprocessing and provider migration.
2. Mux Basic is designed for on-demand use and has lower published early-stage minute-based storage and delivery rates than Cloudflare Stream in the illustrative scenario below.
3. S3 POST policies expose an explicit content-length-range condition. S3 multipart is resumable, but does not by itself set a whole-object application quota; the server must constrain the part plan, authorize completion and verify final size.
4. Mux source-URL ingest is used only after quarantine verification. It does not bypass NexaFilm's authorization, checksum or media-safety gates.

## 2. Provider comparison

| Candidate | Upload and size controls | Original/source retention | Processing and delivery | Pricing shape | Assessment |
|---|---|---|---|---|---|
| **S3 + Mux Basic** | S3 POST policy has a byte-range condition; multipart is resumable with a server-defined part plan. Mux source-URL ingest limits require proof/confirmation. | S3 retains the exact private source. Mux's temporary quality-equivalent MP4 master is not a substitute for exact source custody. | Managed on-demand transcoding, HLS delivery, player and analytics. | Minute-based Mux storage/delivery; first 100k delivery minutes/month free; Basic input free. S3 storage, requests and transfer are extra. | **Preferred conditional combination** — source portability and lower early-stage managed-video price, with more moving parts and cross-provider transfer cost. |
| **Cloudflare Stream** | Direct Creator Upload URL; TUS is required above 200 MB; documented default per-video upload limit 30 GB and up to 120 queued/encoding videos. | Exact uploaded input cannot be downloaded later; MP4 download is an encoded rendition. Separate archive needed for exact source recovery. | Integrated encoding, HLS/DASH and signed/private playback. | $5/month per 1,000 stored video-minute capacity; $1 per 1,000 delivered minutes; ingress/encoding included. | Strongest simple managed-video candidate with documented upload ceiling; source-custody trade-off and higher minute-based cost in the scenario below. |
| **Bunny Stream** | TUS resumable, server SHA-256 upload signature and video GUID. Docs require authorization expiry of at least one hour; a provider-enforced maximum byte size was not confirmed in the reviewed docs. | “Keep original files” is optional and adds storage. | Standard encoding included; storage billed on generated renditions; CDN billed by GB/region. | $1 monthly minimum; Frankfurt default storage $0.01/GB; Asia/Oceania standard delivery $0.03/GB (volume tier differs). | Cost-focused alternative, but expiry and unverified hard byte-cap behaviour do not yet meet our preferred security baseline. |
| **S3 + AWS MediaConvert + CloudFront** | S3 POST size-range policy and multipart; total cap still depends on a controlled part plan and verification. | Exact source remains in S3. | AWS-managed transcoding/CDN, but NexaFilm must orchestrate jobs, queues, IAM, output packaging and delivery. | S3, MediaConvert normalized output minutes, CloudFront, requests and data transfer are separate; region/codec/resolution affect cost. | Maximum control, but a larger engineering and operations burden for this stage. |

## 3. Public pricing comparison

Illustrative USD list-price scenario, before taxes, FX, discounts, S3 archive, requests, cross-provider transfer and other ancillary costs. It assumes 10,000 video-minutes stored for a full month and 100,000 video-minutes delivered in that month.

| Provider | Stored-minute estimate | Delivery estimate |
|---|---:|---:|
| Mux Basic, up to 720p | 10,000 × $0.0024 = **$24** | First 100,000 minutes = **$0** |
| Mux Basic, 1080p | 10,000 × $0.0030 = **$30** | First 100,000 minutes = **$0** |
| Cloudflare Stream | 10 × $5 blocks = **$50** capacity | 100 × $1 = **$100** |

This uses Mux's first storage tier and its first 100k free delivery minutes. Cloudflare storage is prepaid in 1,000-minute capacity blocks and delivery is post-paid. Their billing meters are not identical: Cloudflare bills delivered segments/preloads; Mux bills media seconds delivered, including buffered segments even when they are not watched.

### Other pricing facts and trade-offs

- Bunny standard encoding is included. Storage is charged on each generated resolution; keeping originals, MP4 fallback, thumbnails and captions add storage. Its documented default storage region is Frankfurt at $0.01/GB. Standard Asia/Oceania delivery is $0.03/GB; its Volume tier lists $0.005/GB for the first 500 TB tier.
- AWS MediaConvert Basic is described by AWS as suited to user-generated/short-form internet video. It charges normalized output minutes with codec, resolution and frame-rate factors. S3, CloudFront, requests and transfer are additional; no all-in AWS price is assumed here.
- Mux master export is a high-quality standardized master with a temporary 24-hour URL. It is useful for portability, but not guaranteed to be a bit-for-bit copy of the creator's input. S3 remains the source of truth in the proposed design.

## 4. Recommended end-to-end design

1. Creator requests an upload intent from NexaFilm with metadata only. Server authenticates the session, verified/non-banned account, active channel ownership, quotas and idempotency.
2. Server reserves a draft, immutable random quarantine key and a planned upload size/part layout. No user-supplied bucket, key or path is accepted.
3. Browser receives only time-limited S3 upload-part capabilities for the exact planned object and part lengths. It receives no AWS credentials, bucket listing, object read or delete rights.
4. Browser sends bytes directly to S3. Upload remains incomplete until server-controlled completion verifies the expected parts, byte total, object version and checksum. Abandoned multipart uploads are aborted by expiry and cleanup.
5. Source remains private in S3 quarantine. NexaFilm independently checks file signature, container/codec, duration, dimensions, track count, malware scan result and policy. User declarations and file extensions are hints, never proof.
6. After quarantine checks pass, NexaFilm creates a Mux Basic on-demand asset using a short-lived, exact-object S3 signed GET as the asset input. The signed GET is never returned to the browser or logged. Confirm Mux accepts the maximum planned size and completes the fetch before URL expiry.
7. Verified Mux webhook events are signature-checked, timestamp-checked and deduplicated. NexaFilm reconciles asset state via API; a webhook alone cannot authorize publication.
8. The source remains private in S3 under retention policy. Mux playback uses a signed/private playback policy. READY means technically processed only; video visibility remains PRIVATE and publishedAt remains null until separate moderation and publication approvals.

### Why not Mux Direct Upload as the only intake?

Mux Direct Upload is resumable and creates an asset when upload completes, but the standard flow puts the source directly into Mux. Mux's master export is a temporary quality-equivalent file, not guaranteed exact source bytes. The proposed S3 archive is therefore the original-file source of truth.

### Why not Cloudflare Stream as the default now?

Cloudflare Stream is operationally simpler: one-time direct upload URL, TUS for larger uploads, maxDurationSeconds and expiry metadata, a documented 30 GB per-video default, and simple minute-based pricing. Its decisive trade-off for this design is that Cloudflare explicitly says the exact uploaded input cannot be downloaded later. A separate source archive is still required if NexaFilm promises creators that their original file remains recoverable.

## 5. Proposed beta upload policy values

These are recommended **initial design defaults** for the next checkpoint. They are not active restrictions or environment variables yet. Validate cost, mobile UX and provider limits before they become executable policy.

| Policy | Proposed beta default | Reason / implementation note |
|---|---:|---|
| Maximum source file | **4 GiB per video** | Large enough for common creator uploads while bounding transfer/storage cost. Enforce actual object bytes, not browser metadata. |
| Maximum duration | **120 minutes** | Supports long-form content while bounding processing. Verify actual stream duration after probing. |
| Maximum source resolution/frame rate | **3840×2160 at up to 60 fps** | Preserve common 4K creator masters; reject out-of-policy media after probe. |
| Accepted initial containers/codecs | **MP4 or MOV; H.264 or H.265 video; AAC audio** | Narrow first-release allowlist. Probe actual streams; extensions and MIME declarations are untrusted. |
| Initial managed playback ceiling | **1080p, Mux Basic** | Reduces first-release processing/delivery cost; exact source remains archived for reprocessing. |
| Concurrent transfer | **1 active upload per account** | Bounds simultaneous resource use. |
| Unfinished intents | **Maximum 3 per account** | Prevents unlimited quota reservation and abandoned intent buildup. |
| Upload intent lifetime | **24 hours** | Gives creators time to recover/retry; expiry releases reservations and aborts multipart sessions. |
| Signed upload-part capability | **15 minutes per issued part URL** | Short bearer lifetime; refresh only after owner and active-intent checks. Verify signing behaviour in proof. |
| Source retention | **While video is active; deletion purge after a 30-day recovery window** | Proposed creator recovery period; final rule requires privacy/legal review and clear notice. |

Do not treat these values as a substitute for daily byte quotas, moderation policy, copyright holds, exceptions or rate limits. If 4 GiB × 64 fixed 64-MiB parts is used, the final part must equal the exact declared remainder; no unplanned part number or length is accepted. The implementation must prove that signed requests prevent a part exceeding its reserved length. Otherwise use a provider or gateway that enforces the whole-object cap before bytes are accepted.

## 6. Cost and abuse guardrails

- Maintain per-account and per-channel byte reservations before issuing any storage capability. Reservation and intent creation must be atomic and idempotent.
- Enforce the exact source byte cap at the storage edge or trusted upload gateway. Browser-side checks or post-upload rejection alone are not adequate cost protection.
- Set maximum active uploads, unfinished intent count, daily byte quota and retry/reissue limits. Release reservations exactly once on completion, cancellation, rejection or expiry.
- Track S3 source storage, incomplete multipart parts, S3 requests, source-to-Mux transfer, Mux stored minutes, delivered minutes and output resolution separately. Add budget alerts before upload release.
- Abort incomplete multipart uploads on cancellation/expiry and configure a lifecycle backstop. AWS bills stored multipart parts until completed or aborted.
- Do not pre-create unlimited Mux assets. Create an asset only after source verification; reconcile and remove provider-side failed/orphaned assets.

## 7. Mandatory go/no-go gates before provider integration

The next checkpoint must prove these without weakening Phase 3.1 requirements:

1. **S3 upload-size enforcement:** prototype a private multipart upload where NexaFilm fixes total expected bytes, part count and exact part lengths before signing. Verify an oversized/unplanned part is rejected by S3, not merely at final completion. If this cannot be enforced, do not pass storage URLs to browsers; evaluate a trusted gateway or another provider policy.
2. **Resumability and cleanup:** prove pause/resume, one-part retry, same-part replacement, cancellation and server-side abort. Add incomplete multipart lifecycle cleanup and prove reservation release is exactly once.
3. **S3 source integrity:** use a private bucket and server-generated keys; verify checksum, byte size and object version after completion. Ensure a presigned write cannot overwrite an accepted version. Preserve source object version in the database.
4. **Mux ingest:** create a test asset from a short-lived S3 presigned GET URL. Confirm maximum source size, supported formats, fetch time, URL lifetime, webhook behaviour, deletion/retention and provider-side copies. Do not make source objects public.
5. **Privacy and contracting:** confirm region/residency, DPA, subprocessors, deletion, retention, support terms, account limits and data-transfer prices. Public docs alone do not settle contractual controls.
6. **Cost validation:** use representative 1080p samples and actual S3/Mux settings to measure storage, requests, cross-provider transfer, processing, delivery and tax/currency effects. Set budget alerts and hard quotas before upload release.
7. **Operational readiness:** confirm incident contacts, webhook signature verification, retries/reconciliation, source archive restore and account export/deletion path.

**Automatic no-go conditions:** public source bucket/object; storage credentials in browser; no provider-enforced byte ceiling; no immutable source identity; no verifiable webhook; inability to abort incomplete uploads; inability to delete orphaned content; or any automatic-publication path from upload completion.

## 8. Alternatives and fallback triggers

- **Cloudflare Stream:** reconsider if Mux URL ingest/limits fail or a simpler managed pipeline outweighs minute-based cost. It has a documented 30 GB per-video default and TUS for files over 200 MB. Keep a separate source archive because Stream cannot return the exact original input.
- **Bunny Stream:** reconsider only after Bunny confirms provider-enforced max bytes, allowed object sizes, expiry handling, original-file retention and storage-region suitability in writing. Its documented TUS authorization lifetime is at least one hour.
- **AWS MediaConvert:** use if vendor portability, regional source custody or custom processing outweighs managed-service simplicity. It needs S3, IAM-scoped MediaConvert role, job orchestration, output bucket, CDN, monitoring and lifecycle. Price normalized output minutes plus surrounding services.

## 9. Phase 3.2 acceptance record

- [x] Compared Mux, Cloudflare Stream, Bunny Stream and AWS S3/MediaConvert using current official public documentation.
- [x] Compared authorization, resumability, documented caps, source retention, processing, delivery, pricing meters and operational complexity.
- [x] Selected a provisional preferred architecture: private S3 source/quarantine + Mux Basic on-demand processing/delivery.
- [x] Documented why Mux's master export is not a substitute for NexaFilm's exact source archive.
- [x] Added an illustrative cost model and proposed beta policy values, with ancillary-cost exclusions.
- [x] Set proof gates for multipart byte enforcement, Mux S3-URL ingest, source integrity, privacy/contract, measured cost and operational readiness.
- [x] No account signup, purchase, bucket, API key, secret, source-code integration, database/schema migration, upload route or Production change was made.

**Phase 3.2 exit: PASS — provider/policy evaluation and provisional design choice only.** No provider has been activated and no upload is enabled. The provider choice is conditional on Section 7.

**Next single task:** Phase 3.3 — finalize the UploadIntent/outbox/quota logical data model and owner-bound authorization contract, including multipart byte-cap threat cases. Design and tests only; no database migration or provisioning until a dedicated NexaFilm database is available and separately approved.

## 10. Official sources reviewed

Pricing and product terms can change; values above reflect public documentation reviewed on 2026-11-29.

### Mux
- [Mux Video pricing overview](https://www.mux.com/docs/pricing/overview)
- [Upload files directly / resumable Direct Upload](https://www.mux.com/docs/guides/upload-files-directly)
- [Create an asset from a source URL](https://www.mux.com/docs/api-reference/video/assets)
- [Download for offline editing / master access](https://www.mux.com/docs/guides/download-for-offline-editing)

### Cloudflare Stream
- [Stream pricing](https://developers.cloudflare.com/stream/pricing/)
- [Direct creator uploads and TUS](https://developers.cloudflare.com/stream/uploading-videos/direct-creator-uploads/)
- [Stream FAQ / upload limits and original input retention](https://developers.cloudflare.com/stream/faq/)
- [Download video or audio](https://developers.cloudflare.com/stream/viewing-videos/download-videos/)

### Bunny Stream
- [Stream pricing](https://bunny.net/docs/stream/pricing)
- [TUS resumable upload and authorization expiry](https://bunny.net/docs/stream/tus-resumable-uploads)

### AWS
- [S3 POST policy conditions, including content-length-range](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/sigv4-HTTPPOSTConstructPolicy.html)
- [S3 multipart upload limits](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html)
- [S3 multipart upload workflow and abort behaviour](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
- [S3 presigned uploads and checksums](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)
- [MediaConvert pricing and Basic tier](https://aws.amazon.com/mediaconvert/pricing/)
- [S3 pricing](https://aws.amazon.com/s3/pricing/)
