# Phase 4.9.7 — Immutable Private Source-Staging Provider Review

**Status:** Recommendation ready; provider approval and provisioning pending  
**Date:** 2026-12-07  
**Repository reviewed:** Prakash7920/movieshub, main branch  
**Decision under review:** Source-of-truth storage for original video masters before Mux ingestion  
**Scope:** Provider and architecture selection only  
**Change boundary:** Documentation only. No cloud account, storage bucket, access key, Mux asset, media upload, database, deployment, or Production resource is created or modified.

## 1. Decision summary

**Recommended primary source-staging provider: Amazon S3 Standard in ap-south-1 (Mumbai).**

Why this is the strongest match for NexaFilm's current acceptance criteria:
- Native S3 Version IDs provide a provider-generated immutable object-version identity.
- S3 Versioning preserves prior versions after overwrite/delete-marker operations.
- S3 Object Lock provides version-level retention and legal holds.
- S3 supports SHA-256 checksums for upload-integrity validation; the application will still calculate its own full-file SHA-256 after upload, including for multipart assets.
- A short-lived, version-pinned S3 GET presigned URL can be supplied to Mux for server-side ingest.
- Mumbai is an established AWS Region in India and is enabled by default for AWS accounts.
- The existing repository already has optional generic storage environment fields that can map naturally to an S3 adapter.

**Important cost warning:** Mux will fetch the source from a URL outside S3. S3 internet data transfer out is generally billable beyond the AWS monthly free allowance. This one-time ingest transfer must be included in the media cost model. The Mux copy then becomes the streaming/delivery asset; S3 remains the controlled original master.

The recommendation is not permission to create an AWS bucket or use licensed content. Account access, rights scope, data-residency obligations, retention, and a Preview-only cost ceiling must be approved before provisioning.

## 2. NexaFilm requirements and repository fit

The source-staging provider must support:
1. Private-by-default objects and server-only credentials.
2. A stable immutable identity for every accepted source version.
3. Prevention of overwrite/delete while the source is protected.
4. Trusted SHA-256 calculation by NexaFilm, independent of a browser-provided checksum.
5. A short-lived, read-only URL for Mux to retrieve the exact approved source.
6. Rights-aware retention and an audited takedown/deletion path.
7. Region selection and a transparent cost model.
8. A provider adapter so the database and media workflow remain vendor-neutral.

The inspected main branch currently defines optional STORAGE_BUCKET, STORAGE_ENDPOINT, STORAGE_ACCESS_KEY, and STORAGE_SECRET_KEY in lib/env.ts, but does not implement a storage adapter or upload workflow. These optional variables are not evidence of an existing bucket or a configured provider. The README says playback remains disabled pending rights and secure delivery.

## 3. Provider comparison

### 3.1 Amazon S3 — recommended primary

**Strengths**
- Native object version IDs; each overwrite creates a distinct version and prior versions can be retrieved by ID.
- Versioning and Object Lock provide strong source-retention controls. Compliance mode cannot be bypassed during its retention window; Governance mode can be bypassed only by specially permissioned principals.
- AWS Signature V4 presigned URLs support temporary GET/PUT access. AWS also supports a broad range of checksum algorithms, including SHA-256.
- India region options include Mumbai ap-south-1 and Hyderabad ap-south-2. Mumbai is the default-enabled option; Hyderabad is an opt-in region.
- S3 has mature lifecycle, IAM, audit, encryption, and operational controls.

**Trade-offs**
- Storage and request charges are higher than R2 or Backblaze B2 in the indicative rates below.
- S3 internet egress to Mux is billable beyond the monthly free transfer allowance. The AWS pricing page states that the first 100 GB/month of internet data transfer out is free across AWS services and regions, with exclusions.
- IAM, bucket policy, versioning, encryption, lifecycle, Object Lock, and cost alerts require careful setup. Account onboarding may take more effort than R2.

**Recommended configuration if approved**
- Region: ap-south-1 (Mumbai) for the first Preview bucket. Validate the Vercel runtime and Mux ingest performance before finalizing. Hyderabad may be tested later if the runtime and account configuration justify it.
- Storage class: S3 Standard during ingest and active source review; do not move source masters to an archival class until retrieval and restore requirements are tested.
- Bucket: private, Block Public Access enabled, versioning enabled, encryption at rest enabled.
- Object identity: persist the exact S3 VersionId, not only bucket/key.
- Upload integrity: calculate full-file SHA-256 in NexaFilm after upload and persist it with sourceVersionId and S3 VersionId. Use S3 native checksum validation as an additional transfer-integrity control. Do not treat a multipart composite checksum or ETag as the full-file SHA-256.
- Mux access: generate a short-lived GET URL pinned to the exact S3 VersionId, scoped to the one approved source object.
- Retention: begin with Governance-mode retention only after legal retention and takedown rules are defined. Keep bypass permission outside the application runtime role. Do not enable Compliance mode or an indefinite lock without explicit legal approval, because a locked source may not be deletable before its retain-until date.
- App identity: separate upload, read-for-Mux, and break-glass retention/deletion permissions. The app's ordinary runtime identity must not have permission to permanently delete object versions or bypass Governance retention.

### 3.2 Cloudflare R2 — low-cost alternative

**Strengths**
- Standard storage is listed at $0.015 per GB-month and internet egress is free.
- S3-compatible API and server-generated presigned GET/PUT URLs.
- Bucket Lock rules can prevent overwrite and deletion for a configured period or indefinitely.
- Conditional writes support If-None-Match: * for create-once semantics.
- Suitable for a low-cost Preview or media-ingest staging layer when app-managed immutable object IDs are acceptable.

**Trade-offs**
- The R2 S3 API compatibility page lists PutBucketVersioning as unimplemented; R2 does not provide the same native S3 VersionId history model.
- R2 bucket locks are configured as bucket rules and can be changed/removed by an appropriately privileged account operator; they are not identical to S3 Object Lock Compliance mode.
- R2 location hints such as APAC are best-effort placement guidance, not a guarantee of India residency. Its listed jurisdiction choices do not provide an India-only bucket jurisdiction.
- Because a provider-native version ID is absent, NexaFilm would have to use a generated sourceVersionId plus a never-reused object key, atomic If-None-Match: * creation, and a bucket-lock policy. This is viable only if the lineage contract explicitly accepts an application-managed immutable locator and security testing confirms the lock policy cannot be changed by ordinary runtime credentials.

**Conclusion:** Strong price and egress alternative, but not the preferred master source for a workflow that currently expects a provider-native immutable object-version identity and stronger retention separation.

### 3.3 Google Cloud Storage — technically credible India-region alternative

**Strengths**
- Mumbai asia-south1 and Delhi asia-south2 locations are listed.
- Every object has a generation number that uniquely identifies its immutable data generation; object versioning retains noncurrent versions.
- Object Retention Lock supports per-object retention, with Locked retention preventing the retention date from being shortened or removed.
- V4 signed URLs provide time-limited object access for Mux ingest.
- Server-side CRC32C and MD5 checks validate transfer integrity; NexaFilm must still compute and persist its own SHA-256.

**Trade-offs**
- Introduces a Google Cloud storage SDK, service identity, and credential model not currently represented in the NexaFilm environment template.
- The pricing page makes storage costs location-dependent; use the Google Cloud Pricing Calculator with asia-south1 and the actual workload before approval.
- Locked retention settings are difficult or impossible to reverse early; the content takedown and rights-expiry policy must be defined before enabling them.

**Conclusion:** Best alternative if India-region storage and generation-based object identity are priorities, but it requires a separate provider integration and account setup.

### 3.4 Backblaze B2 — economical archive alternative, not preferred primary

**Strengths**
- Published starting storage price is $6.95 per TB per 30 days.
- Free egress up to 3x average monthly stored data.
- S3-compatible API, file-version history, and Object Lock with Governance/Compliance retention modes.
- Reasonable candidate for a lower-cost independent backup/secondary copy after the primary source lifecycle is established.

**Trade-offs**
- Published data regions are US East, US West, EU Central, and Canada East; no India region is listed.
- Mux ingest and Indian source-management operations would be geographically farther from the storage region.
- Do not assume the free-egress allowance covers every transfer pattern; check the account's measured average stored data and monthly transfer.

**Conclusion:** Not recommended as NexaFilm's first source-staging provider while India-region placement is a design preference.

## 4. Indicative monthly storage-cost comparison

Reference basis: 1,000 GB of Standard/hot source storage for one month, before taxes, request charges, version copies, retention effects, transfer, or optional features.

| Provider | Published indicative storage rate | Approximate storage-only cost |
|---|---:|---:|
| AWS S3 Standard, Mumbai | About $0.025/GB-month, third-party current price-list estimate | About $25/month |
| Cloudflare R2 Standard | $0.015/GB-month | About $15/month |
| Backblaze B2 | $6.95/TB/30 days | About $6.95/month |
| Google Cloud Storage Standard, Mumbai | Location-dependent; calculator confirmation required | Not quoted here |

These are not final invoices. AWS rates are regional and tiered, and data transfer out to Mux is a separate material cost. R2 lists no internet egress charge. Backblaze's free egress is subject to its 3x average-storage allowance. Google Cloud rates depend on bucket location and storage class.

For planning, the relevant monthly formula is:

**Monthly cost = live source storage + retained historical versions + request charges + Mux-ingest egress + temporary multipart/staging storage + tax.**

A movie re-ingest may create additional temporary transfer and storage usage. The application must prevent repeated duplicate ingests.

## 5. Recommended source-staging design

### 5.1 Canonical path

1. Create an UploadIntent only after server-side authorization.
2. Allocate a unique sourceVersionId and a non-reusable storage key for that upload attempt.
3. Upload to a private Preview-only staging bucket.
4. Read the exact stored object version from the provider.
5. Stream the entire stored object through a trusted server-side SHA-256 calculation. Record the exact object version, byte length, media type, and full-file SHA-256.
6. Verify the stored bytes against the completed upload and fail closed on mismatch.
7. Attach structured rights evidence and human approval to that exact sourceVersionId.
8. Generate a short-lived, read-only, version-pinned source URL and ask Mux to ingest that exact approved source.
9. Persist the Mux asset as a rendition of that sourceVersionId without mutating prior lineage.

### 5.2 Rights and retention controls

- The upload role must not approve rights.
- The media reviewer must approve the exact source version and the intended VOD use, territories, start/end dates, and agreement reference.
- No ingest URL may be generated while rights are pending, rejected, expired, revoked, or mismatched.
- Retention must not block a legally required takedown indefinitely. Define a retention schedule and a tightly controlled emergency deletion/break-glass procedure before enabling Object Lock.
- Keep provider credentials, signed URLs, and playback tokens out of logs, analytics, client code, and database records.
- Maintain an independent source-version record in PostgreSQL; storage-provider version metadata is evidence, not the application identity.

## 6. Decision and approval boundary

**Initial recommendation:** Amazon S3 Standard in ap-south-1 (Mumbai).

**Owner decision (2026-12-07): APPROVED — Google Cloud Storage Standard in asia-south1 (Mumbai) for Preview source staging.** This supersedes the initial S3 recommendation for this Preview checkpoint. Approval is limited to provider/region selection; it does not authorize resource provisioning, credential creation, media upload, application implementation, or any Production change. Before provisioning, confirm the rights/data-location constraints, retention and takedown policy, and Preview spend ceiling. Use GCS object generation as the immutable provider object-version identifier, with trusted server-computed SHA-256 and version-pinned short-lived signed GET access for Mux ingest.

This choice prioritizes exact native object-version identities, strong retention controls, SHA-256 checksum support, and an India region. The trade-offs are AWS onboarding complexity and Mux-ingest egress cost. If AWS account access or operational setup remains a blocker, Google Cloud Storage in Mumbai is the strongest technical alternative. R2 may be reconsidered for low-cost Preview use if application-managed immutable locators and non-India APAC placement are explicitly accepted.

Before provisioning, obtain explicit owner approval for:
- the provider and region;
- whether the applicable rights agreements impose India-only storage or other location restrictions;
- retention duration and takedown/break-glass rules;
- the Preview-only monthly spend ceiling;
- the first synthetic or rights-cleared test asset.

**No bucket, cloud account, secret, paid plan, or media upload is approved by this recommendation.**

## 7. Acceptance criteria for Phase 4.9.7

- [x] Compare providers for version identity, retention/immutability, checksums, private Mux ingest access, region, and cost.
- [x] Identify provider limitations and avoid treating ETag as full-file SHA-256.
- [x] Recommend one primary provider and document alternatives.
- [x] Keep the decision documentation-only and Preview-scoped.
- [ ] Owner approval of provider and region.
- [ ] Legal confirmation of storage-location and retention obligations.
- [ ] Separate provisioning checkpoint and Preview cost ceiling.

**Checkpoint result: PROVIDER/REGION APPROVED (Google Cloud Storage Mumbai); PROVISIONING NOT AUTHORIZED.**

## 8. Official references

### Amazon S3
- [S3 Versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/versioning-workflows.html)
- [S3 Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)
- [S3 upload checksum validation](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity-upload.html)
- [S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)
- [S3 pricing](https://aws.amazon.com/s3/pricing/)
- [AWS Regions in India](https://aws.amazon.com/local/india/)

### Cloudflare R2
- [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [R2 Bucket Locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)
- [R2 conditional operations](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)
- [R2 S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/)
- [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
- [R2 data location](https://developers.cloudflare.com/r2/reference/data-location/)

### Google Cloud Storage
- [Bucket locations](https://cloud.google.com/storage/docs/locations)
- [Object generation and immutability](https://cloud.google.com/storage/docs/objects)
- [Object Versioning](https://cloud.google.com/storage/docs/object-versioning)
- [Object Retention Lock](https://cloud.google.com/storage/docs/object-lock)
- [Signed URLs](https://cloud.google.com/storage/docs/access-control/signed-urls)
- [Storage pricing](https://cloud.google.com/storage/pricing)

### Backblaze B2 and Mux
- [B2 pricing](https://www.backblaze.com/cloud-storage/pricing)
- [B2 data regions](https://www.backblaze.com/docs/en/cloud-storage-data-regions)
- [B2 file versions](https://www.backblaze.com/docs/cloud-storage-file-versions)
- [B2 Object Lock](https://www.backblaze.com/docs/cloud-storage-object-lock)
- [Mux fundamentals and URL-based ingest](https://www.mux.com/docs/core/mux-fundamentals)
