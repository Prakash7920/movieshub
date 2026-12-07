# NexaFilm Phase 4.9.4 — Delivery Provider Selection and Cost/Security Review

**Review date:** 2026-12-07 (Asia/Kolkata)
**Status:** REVIEW PASS — technical recommendation issued; provider activation and procurement NOT approved
**Branch:** `rebuild/youtube-style-video-platform`
**Scope:** provider-neutral comparison only; no account access, provisioning, subscriptions, billing changes, runtime secrets, media or database mutation.

## 1. Decision summary

**Recommended technical candidate for the next isolated PoC:** Amazon S3 (versioned private source and rendition objects) + AWS Elemental MediaConvert (HLS/ABR packaging) + Amazon CloudFront (OAC to keep S3 private, path-scoped signed cookies for HLS child resources).

This is the closest fit to NexaFilm's Phase 4.8 model, which persists source/rendition object keys, object-version identifiers and SHA-256 values. S3 assigns unique immutable Version IDs and can retrieve a specified noncurrent version. MediaConvert supports Apple HLS/CMAF/DASH output groups. CloudFront supports signed cookies with wildcard resource policies and OAC-restricted private S3 origins. However, the CloudFront-to-S3 exact-VersionId path and cache semantics remain a mandatory PoC gate; they are not claimed as solved by this review.

**No provider is formally activated or provisioned.** AWS is recommended for a proof-of-concept only, subject to separate owner approval. The existing playback route/grant and public media delivery stay NO-GO.

## 2. NexaFilm acceptance requirements

Any selected provider must pass all of the following:

1. Persist and address the exact accepted source version and every playback rendition version, including stable object/version identity and a verified SHA-256 digest.
2. Bind an authorization grant to one video, asset, source version and selected rendition revisions; never silently follow a mutable 'latest' asset alias after authorization.
3. Authenticate the HLS multivariant manifest, every variant playlist, initialization object, media segment, subtitle and key/license resource where applicable.
4. Prevent direct public-origin access and prevent one user's grant from being accidentally reused or exposed by cache behavior.
5. Provide a bounded grant lifetime and a tested revocation bound. The application must understand whether revoke is immediate, delayed by token TTL, or only possible by rotating/revoking a broader signing key.
6. Expose enough audit, job and usage data to reconcile each rendition row with the provider-produced bytes and monthly spend.

## 3. Candidate comparison

| Candidate | Version-lineage fit | Access control and HLS | Cost model observed in public docs | Assessment |
|---|---|---|---|---|
| **AWS S3 + MediaConvert + CloudFront** | **Best native fit.** S3 VersionIds + immutable key prefixes can map to Phase 4.8 source/rendition rows. Exact VersionId through CloudFront/cache remains unproven and must be tested. | CloudFront signed cookies can cover a set of files under a wildcard path. OAC can restrict S3 reads to the intended CloudFront distribution. Per-session immediate revocation needs extra proof; short cookie expiry alone only bounds residual access. | S3 object storage/version/request costs; MediaConvert normalized output-minutes; CloudFront regional data transfer and request charges; optional logging/edge functions. Region, codecs, bitrate ladder, storage and viewers determine cost. | **Recommended for a PoC** because it best preserves the current schema, but operationally the most complex. |
|
| **Cloudflare Stream** | Managed Stream uses a provider video UID and provider-generated HLS/DASH manifests; reviewed docs do not expose independent output-object VersionIds/digests per rendition. Need a provider-asset version adapter or change to the exact-rendition contract. | Signed tokens can gate a video UID and be used in custom-player HLS URLs. Custom token expiry can be bounded (maximum 24h in the current docs); access rules can restrict IP/geo. Stream warns its manifests are dynamic and must not be cached/stored. Per-grant immediate revocation was not evidenced in the reviewed docs. | $5/month per 1,000 stored video minutes capacity; $1 per 1,000 delivered minutes. Ingress and encoding included; bandwidth has no separate egress fee. Buffering/preload requests can count as delivered minutes. | Simplest managed operations and clearest video-minute pricing; requires adaptation of the Phase 4.8 object-lineage contract. |
|
| **Mux** | Managed Asset/Playback ID model; reviewed public docs did not show individual rendition-object VersionIds or an HLS child-file inventory with stored SHA-256 identities. Could pin a provider asset/Playback ID per source version, but that is not the same tuple currently persisted. | Signed playback IDs use server-issued JWTs. Expiry is checked for each content request and documentation says tokens should last at least the full asset duration; deleting a playback ID blocks new access but an already-started viewer may continue for a limited period. | Public pricing currently lists first 100,000 monthly delivery minutes free, then 720p base delivery from $0.0008/min; storage from $0.0024/min-month. Price scales by resolution and quality; higher tiers/features cost more. | Strong managed platform and signed access, but token expiry/revocation semantics must be reconciled with the app's 5-minute grant contract; lineage model requires adaptation. |
|
| **Bunny Stream** | Managed Stream security docs focus on the provider video library/video ID and Pull Zone/CDN tokens; no independently versioned rendition-object identity tuple was found in reviewed docs. | CDN token authentication is supported at Pull Zone level and applies to direct MP4, HLS playlists, segments, thumbnails and previews. Embed tokens protect the player separately; for NexaFilm custom-player HLS use CDN token authentication, not embed-only protection. | Advertised starting rates: encoding free, storage from $0.01/GB, CDN from $0.005/GB; actual geography, storage replication and traffic mix matter. | Potentially lowest headline GB-based pricing, but requires a version-lineage adapter and a deeper revocation/cache PoC. |
|
| **Cloudflare R2 (object store only)** | R2 S3 compatibility page explicitly marks `GetBucketVersioning` unsupported. Conditional `If-None-Match: *` writes can atomically provide create-only key semantics, but that is not equivalent to S3's native VersionId lifecycle/history. | Would need a separate CDN/auth layer and proof of every HLS child request and origin lockdown. | R2 charges storage, Class A/B operations and applicable features; internet egress is marketed without egress fees. Exact rates depend on storage class and operations. | **Not a drop-in fit** for the current `storageObjectVersion` contract without changing that contract to immutable keys/content hashes or introducing another version anchor. |

## 4. Detailed recommended AWS architecture

### Storage and rendition production

- Keep originals in a private, versioning-enabled S3 bucket. Record the returned S3 VersionId and source SHA-256 in `VideoAssetSourceVersion`.
- Run MediaConvert only against a specifically selected source VersionId. Generate a small, explicit HLS/CMAF output ladder; each job writes to a new unique path containing the source-version ID, profile and rendition revision.
- For each playlist, init file, segment, subtitle and other required playback object, inventory its object key, S3 VersionId, size, MIME type and SHA-256. Persist that inventory against the immutable rendition revision. Do not treat the top-level master playlist as the only versioned media resource.
- Enforce create-only rendition paths and tightly restrict the transcoder identity from rewriting existing paths. A repeated job must append a new revision/prefix, never replace already referenced bytes.

### Delivery authorization

- Expose the S3 bucket through CloudFront with Origin Access Control and a bucket policy that grants only the intended distribution's service principal access. Direct public S3 reads stay blocked.
- Issue a custom-policy CloudFront signed-cookie set scoped to only the selected rendition prefix and a short expiry aligned with the application's five-minute grant ceiling. HLS manifests and their relative child resources must all remain inside the same authorized prefix.
- Do not put a share secret, database IDs or S3 object VersionId in a public player DTO. The application can return a playback entry path and set the signed cookies only after current policy and lineage checks.
- Cache immutable content by immutable path/version identity while requiring the viewer's signed-cookie authorization on every request. Do not rely on a cache hit as proof of authorization.

### Unproven mandatory PoC items

1. **Exact-version origin fetch:** determine whether CloudFront can pass `versionId` to S3 and preserve it in a cache key per object, or prove that unique create-only keys are sufficiently immutable for the current object-version contract. Overwrite an object in a controlled test and confirm no later cache miss can return the wrong revision.
2. **Full HLS graph:** authenticate the master playlist, variant playlists, init segments, media segments and subtitles from browser/mobile HLS clients. Test relative and absolute URI layouts, redirects, byte-range requests, CORS and credential forwarding.
3. **Cache isolation:** verify unauthenticated and expired-cookie requests fail even on cache hits; authorized viewers can share cached immutable bytes without auth cookies being included as content identity; ensure version identity cannot collapse into the wrong cache object.
4. **Revocation bound:** verify what happens to an already issued signed cookie after a single grant is revoked. If revocation is only bounded by cookie expiry, document that maximum; if immediate revoke is required, implement and test a request-time deny check or other isolated per-grant control. Global signing-key rotation is not an acceptable substitute for single-session revocation.
5. **Object cleanup and retention:** test deletion markers, lifecycle policies, noncurrent version retention and a minimum retention window longer than the longest active grant plus recovery/audit window. Ensure no lifecycle job can delete an object version referenced by a valid rendition.
6. **Operational reliability:** job retries/idempotency, incomplete transcode cleanup, inventory reconciliation, per-object hash verification, webhook signature validation, DLQ, alarms and budget alerts.

## 5. Public price references and what is not estimated

- AWS S3 pricing includes stored bytes, requests/retrieval, data management and transfer. Each S3 object version is a full stored object and incurs storage/transfer charges; a versioned bucket therefore increases retained-byte spend when older versions remain. MediaConvert usage is calculated using normalized output minutes, affected by codec, resolution, frame rate and quality. CloudFront charges for regional data transfer and HTTP(S) requests. No exact AWS monthly total is responsible without source GB/month, retained revisions, output ladder, region, average delivered bitrate, viewer-minutes, segment duration and cache hit assumptions.
- Cloudflare Stream's published minute model is easy to forecast from stored minutes and delivered minutes, but delivery includes HLS/DASH segment requests and may include preload/buffering. Public pricing shown by Cloudflare docs: $5/1,000 minutes of storage capacity per month and $1/1,000 delivered minutes.
- Mux's public price page currently lists free first 100k delivered minutes/month; 720p base storage starts at $0.0024 per video minute/month and delivery at $0.0008 per delivered minute after the free allocation. Resolution and quality increase rates.
- Bunny Stream's public page advertises encoding at no charge, storage from $0.01/GB and CDN delivery from $0.005/GB. The advertised floors are not guaranteed for all edge regions or replication settings.
- All public prices are indicative, retrieved 2026-12-07; taxes, region, currency conversion, promotions, usage tiers and provider terms may change. Recheck official calculators/quotes before purchase. No exact cost estimate is claimed in this review.

## 6. Recommendation and approval boundary

**Recommendation:** if the owner prioritizes preserving the existing exact object-version/rendition data model, choose AWS S3 + MediaConvert + CloudFront as the candidate for a small isolated proof-of-concept. This is a higher-complexity stack with several charge meters and more IAM/CDN operations. If low operations and simple minute-based billing are the overriding priorities, Cloudflare Stream is the leading managed alternative—but only after approving a provider UID/source-version mapping and changing the version contract deliberately.

No provider has been formally purchased or provisioned. No AWS/Cloudflare/Mux/Bunny account, plan, bucket, distribution, transcoding job, secret, API key, payment method, billing setting, database, public URL or media object was changed. Phase 4.9.4 is a provider review only.

## 7. Verification status

- Provider documents and public pricing pages reviewed: AWS S3 Versioning, CloudFront signed cookies and OAC, MediaConvert ABR outputs and normalized-minute pricing; Cloudflare Stream signed token/manifest and minute pricing; Mux signed playback JWT, revoke behavior and usage pricing; Bunny Stream CDN token coverage and public pricing; Cloudflare R2 S3 API compatibility and conditional writes.
- Technical review exit: PASS — recommendation and mandatory PoC acceptance criteria documented.
- Formal provider selection/procurement: PENDING owner approval and successful Phase 4.9.5 PoC.
- Real playback, provider grants, signed URLs/cookies, HLS serving and media bytes: NO-GO.

## 8. Next single task

After separate approval: **Phase 4.9.5 — AWS exact-version HLS delivery proof-of-concept**, using isolated test objects only. It must prove VersionId pinning through CloudFront, full HLS child-resource authorization, cache isolation, direct-origin denial, single-grant revocation bounds and cost telemetry before any real NexaFilm media path is enabled.