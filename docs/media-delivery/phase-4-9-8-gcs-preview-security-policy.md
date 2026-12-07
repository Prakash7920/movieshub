# Phase 4.9.8 — GCS Preview Bucket Security Policy and Cost Ceiling

**Status:** Owner budget/intake approval recorded; document-level GCS technical validation PASS; independent security design review APPROVED on 2026-12-07; legal/rights confirmation and implementation tests remain pending; provisioning BLOCKED  
**Date:** 2026-12-07  
**Provider decision:** Google Cloud Storage Standard, `asia-south1` (Mumbai), per Phase 4.9.7 owner decision  
**Scope:** Preview source-staging policy only  
**Change boundary:** Documentation only. No Google Cloud project, bucket, service account, key, billing budget, Mux asset, upload, application code, database, deployment, or Production resource is created or modified.

## 1. Executive decision

Use a **dedicated Preview-only GCS bucket in Mumbai** with:

- Uniform bucket-level access enabled; object ACLs disabled.
- Public access prevention enforced.
- Object Versioning enabled; persist the exact GCS object `generation` with every NexaFilm `sourceVersionId`.
- Unique, never-reused object names and create-only upload preconditions.
- Separate upload, source-read/signing, reviewer, and break-glass operator identities.
- Google-managed encryption at rest by default and HTTPS/TLS for requests.
- No locked bucket retention policy in this phase. It is irreversible and could conflict with a lawful takedown or deletion requirement.
- The owner-approved **USD $25/month Google Cloud storage-workload ceiling**, with restrictive Preview intake quotas and billing alerts. This is an operational policy target, **not a GCS-enforced spend cap**.

The owner has approved the $25/month ceiling and initial application-level intake limits for policy planning. The soft-delete setting, retention schedule, and deletion procedure still require legal/security review before any resource is provisioned or any real media is uploaded.

## 2. Approved region and bucket boundary

| Setting | Policy |
|---|---|
| Provider | Google Cloud Storage |
| Location | `asia-south1` — Mumbai, India |
| Storage class | Standard |
| Environment | Preview only; separate project and bucket from any future Production environment |
| Naming | Unique non-public bucket name; no user names, movie titles, or rights-holder names in bucket names |
| Access | Private; no public principals or public object URLs |
| Access model | Uniform bucket-level access; no ACL-based grants |
| Public access prevention | Enforced |
| Versioning | Enabled |
| Encryption | Google-managed encryption at rest; HTTPS/TLS in transit |
| Retention lock | Not enabled pending legal retention/takedown sign-off |

Do not use a dual-region or multi-region bucket for this checkpoint. A single-region Mumbai bucket matches the approved provider/region decision. The location decision does not by itself establish legal compliance for any particular title or licence; rights agreements and applicable obligations must be reviewed separately.

## 3. IAM and trust boundaries

All grants must be bucket-scoped or narrower. Do not grant broad project-level Storage Admin, Storage Editor, or Storage Object Admin to application workloads.

| Principal | Minimum intended capability | Explicitly prohibited |
|---|---|---|
| Upload service identity | Create new objects for a server-authorized UploadIntent; use the JSON API resumable-upload flow with create-only preconditions | Read/list objects, overwrite existing source keys, delete objects, change bucket policy, change versioning/retention |
| Source verification worker | Read the exact object generation for trusted SHA-256 verification | Create, overwrite, delete, list all objects, sign URLs, change bucket settings, approve rights |
| Mux URL-signing workload principal | Call `iam.serviceAccounts.signBlob` only on one dedicated URL-signing service account | Direct object access, upload, overwrite, delete, list objects, bucket administration, rights approval |
| Dedicated URL-signing service account | Read source objects only, using `storage.objects.get`, to authorize generation-pinned signed GETs | Create, overwrite, delete, list objects, bucket administration, service-account key creation, unrelated project roles |
| Rights reviewer | Review rights evidence and approve/reject a specific sourceVersionId in the application | Direct bucket access; upload service credentials; ability to generate ingest URLs |
| Mux | No GCS service-account credential; receives only a short-lived, read-only, generation-pinned signed URL after approval | Bucket IAM membership, write access, broad or permanent object URL |
| Break-glass storage operator | Time-limited, separately approved recovery/deletion and bucket administration | Routine application use; shared service credentials |

Use `roles/storage.objectCreator` as the starting predefined role for the uploader: Google's role definition confirms that it allows object creation but does not grant object read, list, overwrite, or delete permissions. Keep the upload flow on the JSON API resumable-upload path, where the create precondition is available; XML API multipart uploads do not support request preconditions. For the signer, use a custom role limited to `storage.objects.get` rather than `roles/storage.objectViewer`, which also grants object listing. The signer must also have a URL-signing mechanism: when using Google-managed service-account signing, the workload principal needs `iam.serviceAccounts.signBlob` on a dedicated signing service account. Prefer a custom role containing only `iam.serviceAccounts.signBlob`, granted on that one service account; use `roles/iam.serviceAccountTokenCreator` only if required and scope it to that one signing account. Enable the Service Account Credentials API only as part of a separately approved provisioning step. The signing service account must itself have the object-read permission encoded in the signed GET. The application should never use `roles/storage.objectUser`, `roles/storage.objectAdmin`, `roles/storage.editor`, or `roles/storage.admin` as its routine runtime identity.

The bucket's IAM policy must not grant `allUsers` or `allAuthenticatedUsers`. Enforced Public Access Prevention and Uniform Bucket-Level Access are required together. Public Access Prevention does not disable signed URLs: a signed URL remains a time-limited bearer capability, so keep it generation-pinned, read-only, short-lived, and out of logs. Do not grant service-account key creation to the application runtime; prefer workload identity federation or managed workload identity to call the Service Account Credentials API. **Residual signing risk:** `iam.serviceAccounts.signBlob` can sign arbitrary payloads, including JWTs, and can support service-account token creation. It is therefore not a harmless URL-only permission. Grant it to one dedicated signer workload principal on one dedicated signing service account only; keep that signing service account limited to source-bucket `storage.objects.get`, with no write/delete/list or unrelated project permissions. An independent security approver must explicitly accept this residual capability before provisioning. Any key-based signing exception must be separately reviewed, stored in a secret manager, rotated, and excluded from logs and client bundles.

## 4. Immutable source identity and upload integrity

The authoritative lineage tuple is:

`sourceVersionId + bucket + objectName + generation + byteLength + sha256`

Rules:

1. Allocate a random, non-reusable object name for each UploadIntent. Never derive storage paths from an untrusted filename.
2. Create the object through the JSON API resumable-upload flow with `ifGenerationMatch=0` (create only if no live object exists at that name). Fail closed on a `412 Precondition Failed`; allocate a new object name rather than retrying with overwrite semantics. Important GCS nuance: this precondition also succeeds when the name has only noncurrent generations and no live object. Therefore, the application must enforce a permanent no-reuse rule for object names, including after deletion/cleanup, backed by a unique database constraint or tombstone. Never recycle an object name.
3. After upload completion, read the exact object generation and calculate a full-file SHA-256 in trusted server-side code. Do not trust a browser-supplied digest or an ETag as the full-file digest.
4. Persist the returned GCS `generation` as the provider version identifier and bind it immutably to the application's `sourceVersionId`. Also record byte length, detected media type, verification result, upload intent, and timestamps.
5. All verification and Mux reads must name the exact generation. Generate the Mux GET as a V4 signed URL against the GCS XML API endpoint and include the `generation` query parameter in the signed canonical request; GCS documents that this parameter selects the exact object generation. Signed URLs work only with Cloud Storage XML API endpoints. Never resolve “latest object at this key” after the sourceVersionId is created.
6. Reject a mismatched checksum, byte length, media signature, missing generation, or unexpected content type. A rejected upload cannot enter the Mux ingest queue.
7. A source replacement is a new UploadIntent and sourceVersionId, never an in-place update to an existing source.

The GCS generation is the provider's immutable object-version identity; the NexaFilm sourceVersionId remains the application's canonical identity. Object Versioning preserves noncurrent versions, but it is not a substitute for restrictive IAM or an explicit retention/takedown policy.

## 5. Upload limits for an initial Preview

These are deliberately conservative **proposed application-level guardrails**, not claims about GCS hard service quotas.

| Control | Proposed Preview limit |
|---|---:|
| Maximum single source object | 5 GiB |
| Maximum new source intake per calendar month | 20 GiB |
| Maximum live source storage | 50 GiB |
| Maximum concurrent active UploadIntents | 2 |
| Maximum active or pending UploadIntents per calendar month | 10 |
| Upload authorization | One UploadIntent, one unique object name, one source version |
| Upload initiation authorization | Target expiry of 60 minutes for any signed initiation URL; preferably have the server initiate the resumable session after re-authorizing the UploadIntent |
| Mux ingest URL | Read-only, pinned to the approved generation, target expiry 60 minutes; renew only after rechecking rights and source identity |

Enforce limits before issuing upload authorization, continuously while bytes are transferred, and again after upload completion using trusted byte counts. A post-upload rejection alone is insufficient to prevent excessive transfer or storage costs. Before real uploads, prove that the selected upload architecture can stop a transfer at the approved 5 GiB per-object limit and enforce monthly intake/storage quotas. If direct-to-GCS resumable uploads cannot enforce the byte limit during transfer, use a server-mediated streaming path or another tested control that can abort the upload at the limit. Reject over-limit uploads and clean up incomplete upload sessions under a separately tested procedure. A GCS resumable session URI is a bearer credential: anyone possessing it can upload to the session without further authentication. GCS documents that a session URI expires after one week, not 60 minutes, and can be cancelled before expiry. The 60-minute target applies only to a signed initiation authorization, not to the resulting session URI. Keep any session URI out of logs, analytics, support tickets, and persistent client storage; restrict its handling to the authorized upload flow and cancel abandoned sessions when possible. A Mux signed GET URL is a separate bearer capability with its own expiry.

Before real-media upload, test the maximum size and URL-expiry behavior with a synthetic or rights-cleared asset. If Mux cannot reliably fetch a source within the proposed URL lifetime, adjust the lifetime only after a documented Preview test; do not turn the URL into a permanent public link.

## 6. Encryption, logging, and operational visibility

- Rely on GCS's standard Google-managed encryption at rest for the initial Preview bucket. Consider CMEK only if legal, contractual, or security requirements justify the added key lifecycle and operational dependencies.
- Require HTTPS/TLS for all upload, verification, signing, and object-read requests.
- Explicitly enable Cloud Audit Logs Data Access logging for relevant object `DATA_READ` and `DATA_WRITE` activity; these logs are disabled by default, while Admin Activity logs are enabled by default. Estimate log volume and charges first. Public access is not audited through Data Access logs, reinforcing the requirement to keep Public Access Prevention enforced. Retain the application audit trail even when provider logs are available.
- Application audit events must include actor/service identity, UploadIntent, sourceVersionId, object generation, operation, result, timestamp, and reason. Do not log signed URLs, session URIs, credentials, or media bytes.
- Alert on denied public-access changes, IAM changes, unexpected object deletion, unusual read volume, version-count growth, and repeated failed upload attempts.
- Keep the bucket in a dedicated Preview project or equivalent isolated billing/security boundary. Never reuse this bucket for Production.

## 7. Versioning, soft delete, retention, and takedown

### 7.1 Initial recovery posture

- Enable Object Versioning so a replaced or deleted live object can remain available as a noncurrent generation.
- GCS currently applies a default seven-day soft-delete retention to supported buckets. Confirm the effective setting at bucket creation and include retained deleted data in the storage forecast.
- Do not add an automatic lifecycle rule that deletes noncurrent source generations while the sourceVersionId is referenced by a rendition, active review, audit record, legal hold, or unresolved takedown.
- The first Preview rollout should use no automatic age-based deletion for accepted source masters. Only incomplete-upload cleanup may be automated after its behavior is tested.
- Reassess noncurrent-version cleanup after measured Preview usage and legal retention rules are available.

Object Versioning and soft delete can both preserve additional data and increase storage cost. Overwrites with Object Versioning enabled make the previous live generation noncurrent; deleting an exact generation with soft delete enabled moves that generation into soft-deleted state. Object Versioning is version history, not immutable/WORM retention: principals with sufficient delete permissions and lifecycle policies can still remove generations. Object Versioning does not protect against deletion of the entire bucket; soft delete is the recovery control for deleted buckets where supported.

### 7.2 Retention lock decision

Do **not** lock a bucket retention policy in Phase 4.9.8. Once locked, the retention duration cannot be shortened or removed, and the bucket cannot be deleted until all objects have satisfied the retention period. That permanence is incompatible with making an unreviewed assumption about rights expiry, takedown, or deletion obligations.

Before any real licensed content is accepted, legal/rights owners must approve:
- ordinary source retention duration and the event that starts the clock;
- the treatment of expired, revoked, disputed, and terminated licences;
- any legal/evidence hold and the role allowed to release it;
- whether soft delete is acceptable during urgent takedown or whether a different policy is required;
- whether an unlocked object/bucket retention policy or a locked policy is legally required.

A locked retention policy is a separate explicit decision and must never be enabled by an application deployment or routine migration.

### 7.3 Takedown and recovery runbook

1. Immediately block new Mux ingest and disable/restrict playback for the affected title or rendition.
2. Mark the exact sourceVersionId and all derived renditions as blocked/revoked in the application; stop retries and prevent new signed GET URLs.
3. Identify all source generations, active signed URL expirations, Mux asset IDs, and downstream copies using the immutable lineage record.
4. Preserve required evidence and audit records under the approved legal process. Do not destroy evidence merely to make a storage object disappear.
5. Use a two-person, documented break-glass review to decide whether to restore, quarantine, retain, or delete the exact object generation.
6. If deletion is approved, delete the exact generation, verify the resulting provider state, account for soft-delete retention, and record the operator, approval, generation, timestamp, and outcome.
7. Recheck that playback is disabled and that no active workflow can issue a new ingest URL.

Signed URLs cannot be treated as instantly revocable once issued. Keep them short-lived, do not persist them, and combine expiry with immediate application-side ingest/playback blocking.

## 8. Preview cost ceiling and controls

### 8.1 Owner-approved budget

**Owner-approved ceiling: USD $25 per calendar month for the dedicated Preview GCS workload**, including Standard storage, noncurrent/soft-deleted versions, operations, logging, and GCS network transfer associated with Mux ingest. Taxes and any separate Mux subscription, encoding, or delivery charges are outside this GCS-only amount and require their own budget review.

This is a deliberately small initial test envelope. Recalculate with the Google Cloud Pricing Calculator for `asia-south1` using measured asset sizes, retained generations, request volume, log volume, and Mux ingest egress before provisioning. Do not treat a storage-only estimate as the complete cost.

### 8.2 Alert thresholds

Create a monthly Cloud Billing budget scoped to the dedicated Preview project **without a Cloud Storage-only service filter**, so all billable project services are in scope, including any separately classified network, logging, or supporting-service charges. Keep the project dedicated to this Preview storage workload so the budget remains attributable. Configure notifications at:

- 50% — review current storage, request, log, and network usage.
- 75% — pause nonessential test uploads and inspect growth.
- 90% — block new UploadIntents until an owner reviews the forecast.
- 100% — keep new source intake disabled; existing data remains untouched pending an explicit owner decision.

Cloud Billing budget alerts are not a hard spending limit. Google's current spend-cap feature is limited to a specific set of services and Cloud Storage is not in the listed eligible services. Therefore, the $25 target must be backed by application-level intake quotas, a dedicated project, alert routing, and an operational pause procedure. Billing data and enforcement can lag, so small overages remain possible. Do not claim that an alerts-only budget guarantees a hard $25 maximum.

### 8.3 Independent intake guardrails

The upload service must refuse new UploadIntents when any one of these is reached: 20 GiB monthly intake, 50 GiB live source storage, 10 monthly intents, 2 concurrent active intents, or the 90% budget-review threshold. The pause applies to new source intake only; it must not delete existing masters, remove legal evidence, or disable necessary rights/takedown controls.

Track monthly usage for:
- live object bytes;
- noncurrent generation bytes;
- soft-deleted bytes;
- incomplete multipart/resumable upload bytes;
- Class A/B operations;
- GCS network egress for Mux ingest;
- Data Access log ingestion and retention.

Any increase to the budget or quotas requires a separate owner approval supported by observed costs and a tested workload.

## 9. Owner decision and provisioning gate

**Owner approval recorded — 2026-12-07:** Approved the USD $25 per calendar month GCS Preview workload ceiling and the proposed initial Preview intake limits in Section 5: maximum 5 GiB per source object, 20 GiB new source intake per calendar month, 50 GiB live source storage, 2 concurrent active UploadIntents, and 10 active or pending UploadIntents per calendar month. The one-UploadIntent/one-object/one-source-version rule is also approved as the intended Preview control. The 60-minute targets apply to signed initiation authorization and Mux signed GET URL expiry only; a GCS resumable-session URI is a separate bearer credential that GCS documents as valid for up to one week and cancellable before expiry.

This approval is limited to the GCS Preview policy and application-level guardrails. It does not create a Cloud Billing budget, hard spend cap, Google Cloud project, bucket, service account, key, or storage configuration. It does not approve Mux subscription, encoding, or delivery costs; those remain separately budgeted. Billing alerts remain advisory and small overruns remain possible.

The following gates remain open before provisioning or real-media upload:

- [x] Owner approved the USD $25/month GCS workload ceiling and proposed Preview intake quotas on 2026-12-07 (policy approval only; no billing resource created).
- [ ] Legal/rights owner confirms Mumbai location suitability and source retention/takedown requirements.
- [ ] Owner approves the initial soft-delete duration and confirms whether it conflicts with takedown obligations.
- [x] Independent security reviewer approved the documented bucket IAM matrix, identity separation, public access prevention, audit logging, and `signBlob` residual-risk treatment on 2026-12-07 (PR #24 review; design approval only, not live-configuration verification).
- [ ] Synthetic or rights-cleared test asset and Mux ingest test plan are identified.
- [ ] Upload limits, generation-pinned reads, SHA-256 verification, URL lifetimes, and takedown flow have explicit acceptance tests.
- [ ] Actual Google Cloud and Mux costs are calculated separately; the GCS budget notification recipients and pause operator are identified.
- [ ] Upload-session tests confirm one-time object-key allocation, create-only precondition behavior, generation-pinned signed GETs, and session URI cancellation/expiry handling.

**No cloud project, bucket, service account, key, budget, billing link, storage configuration, media upload, or Production change is authorized by this document.**

## 10. Phase 4.9.8.2 — document-level technical validation

**Validation date:** 2026-12-07  
**Validation method:** Current official Google Cloud documentation review; no live bucket or service account exists in this checkpoint.

| Control | Documentation result | Validation note |
|---|---|---|
| Upload role | PASS | `roles/storage.objectCreator` creates objects but does not grant read, list, overwrite, or delete |
| Create-only precondition | PASS WITH APPLICATION GUARD | `ifGenerationMatch=0` rejects a live-name collision but succeeds if only noncurrent generations remain; permanent name non-reuse is mandatory |
| Immutable source identity | PASS | Persist the exact GCS `generation`; the signed XML API GET must include the `generation` query parameter |
| Signed URL trust | PASS WITH SIGNING GATE | The signed URL is a bearer capability; signer needs `storage.objects.get` and a scoped `iam.serviceAccounts.signBlob` signing path |
| Public exposure controls | PASS | Uniform bucket-level access disables ACL grants; Public Access Prevention blocks public IAM/ACL grants, but does not disable signed URLs |
| Resumable upload security | PASS WITH SESSION LIFETIME CORRECTION | A session URI is a bearer credential and can last one week; the 60-minute target applies only to an initiation authorization, not the session itself |
| Versioning and soft delete | PASS WITH RETENTION CAVEAT | Versioning preserves noncurrent generations; soft delete is separately enabled by default for supported buckets with a seven-day default, but neither is a locked retention policy |
| Audit visibility | PASS WITH ENABLEMENT ACTION | Data Access logs for object reads/writes must be explicitly enabled; Admin Activity logs are on by default |
| Budget coverage | PASS WITH SCOPE CORRECTION | Scope the budget to the dedicated Preview project without a Cloud Storage-only filter; spend caps currently list Gemini API, Agent Platform, Cloud Run, and Cloud Run functions, not Cloud Storage |

**Document-level technical validation: PASS.** This does not constitute a live configuration test, a formal security sign-off, legal approval, or authorization to provision resources.

## 11. Phase 4.9.8.3 — Preview security design assessment

**Review date:** 2026-12-07  
**Review scope:** The written Preview GCS security policy and its documented trust boundaries only.  
**Evidence reviewed:** Current official Google Cloud documentation linked in Section 13, the Phase 4.9.7 provider decision, and the Phase 4.9.8.2 technical validation record.  
**Reviewer status:** Assistant-prepared design assessment plus independent human review: **APPROVED** by GitHub reviewer `Prakash79200-M` on 2026-12-07 at 04:33:20 UTC, against reviewed commit `5f70f7dcb694eaecb6e2a5c07d35ad06bf1121b0`. [Review record](https://github.com/Prakash7920/movieshub/pull/24#pullrequestreview-6215677823). The submitted review body was empty; the approval is recorded as approval of this documented design, not as evidence of live implementation tests.  
**Live configuration tested:** No. No GCS bucket, service account, project policy, audit sink, or billing budget exists in this checkpoint.

### 11.1 Security control assessment

| Domain | Assessment | Evidence / condition |
|---|---|---|
| Private bucket and public access | PASS — design | Require enforced Public Access Prevention, Uniform Bucket-Level Access, and no public IAM principals. Signed URLs remain bearer access outside the public-access prevention control. |
| Upload identity | PASS — design | Use `roles/storage.objectCreator` only for the upload identity. Keep create-only writes on the JSON API with `ifGenerationMatch=0`; permanently never reuse object names. |
| Source integrity and lineage | PASS — design | Trusted full-file SHA-256 plus exact GCS `generation` bound to one immutable `sourceVersionId`. |
| Verification identity | PASS — design | Separate read-only verification identity with `storage.objects.get`; no URL-signing permission. |
| URL-signing identity | APPROVED — design; implementation verification pending | Independent reviewer approved the documented treatment of the `iam.serviceAccounts.signBlob` residual capability. During the later provisioning checkpoint, verify the exact custom role, single-service-account scope, source-bucket read-only permissions, and absence of downloaded keys or unrelated privileges. |
| Signed URL exposure | CONDITIONAL — bearer risk | A generation-pinned V4 GET is narrowly scoped but remains usable by anyone holding it until expiry. Keep the 60-minute target, never log or persist the URL, and test the actual Mux fetch window. |
| Resumable upload session | CONDITIONAL — bearer risk | The session URI is an upload credential valid for up to one week. Do not treat it as a 60-minute token; minimize its exposure and cancel abandoned sessions. |
| Upload size and spend abuse | BLOCKED — implementation proof required | A 5 GiB post-upload check is not enough. Prove hard in-transfer size enforcement and server-side quota/rate checks before enabling real uploads. |
| Audit and alerting | CONDITIONAL — configuration proof required | Enable GCS Data Access `DATA_READ` and `DATA_WRITE`; record UploadIntent/sourceVersionId/generation and URL-issuance events without secret material. Verify audit visibility for the signer and actual Mux fetch path. |
| Recovery, retention and takedown | CONDITIONAL — legal decision required | Versioning and seven-day default soft delete are recovery controls, not WORM retention. No locked retention or automatic deletion of accepted source versions until rights/legal rules are approved. |
| Cost controls | CONDITIONAL — operational ceiling | Owner approved USD $25/month and intake quotas. Budget alerts are not a hard stop; scope budget to the dedicated Preview project and keep Mux costs separate. |

### 11.2 Required security conditions before provisioning

1. **Provisioning-time signer IAM verification:** The documented signer privilege design has independent approval (PR #24). Before enabling signing in a provisioned Preview environment, verify the actual custom IAM role, the `signBlob` grant on exactly one dedicated signing service account, its source-bucket read scope, the absence of unrelated permissions, and that no downloaded service-account keys are used.
2. **Upload byte-limit proof:** Test a transfer that reaches the 5 GiB threshold and confirm the transfer is actually stopped before additional bytes are accepted. Test retry/resume behavior, abandoned session cancellation, monthly intake and concurrent UploadIntent limits.
3. **Signed URL proof:** Generate a V4 GET for a non-production synthetic object, include its exact `generation` in the signed query, verify the correct version is returned, and verify altered generation/query values fail. Confirm 60-minute expiry and the Mux fetch path.
4. **Audit proof:** Confirm GCS object `DATA_READ`/`DATA_WRITE` audit records and the URL-signing call are visible to the designated security operator. Confirm no signed URL or resumable session URI is written to logs.
5. **Public-access negative tests:** Verify that `allUsers` and `allAuthenticatedUsers` grants are rejected while signed URL access works only for the intended object/version and until expiry.
6. **Recovery/takedown tabletop:** Demonstrate blocking new ingest, disabling playback, identifying exact source generations and Mux assets, and running the two-person recovery/deletion approval without bypassing the legal evidence process.
7. **Legal and cost acceptance:** Approve Mumbai data location, soft-delete duration, retention/takedown rules, $25/month GCS workload ceiling, budget notifications, and a named pause operator. Mux subscription, encoding, and delivery remain separately budgeted.

### 11.3 Review disposition

**Independent security design review: APPROVED — 2026-12-07. GCP PROVISIONING: NOT CLEARED.**

The independent GitHub review by `Prakash79200-M` approved this documented Preview design on commit `5f70f7dcb694eaecb6e2a5c07d35ad06bf1121b0` ([review record](https://github.com/Prakash7920/movieshub/pull/24#pullrequestreview-6215677823)). This satisfies the independent approval gate for the written IAM/trust-boundary design, including the documented `signBlob` residual risk. It does not verify a live GCP configuration or complete the required implementation tests. In-transfer upload-size enforcement, generation-pinned signed GET/tamper/expiry tests, audit-log verification, public-access negative tests, recovery/takedown tabletop, and legal/rights confirmation remain open. GCP provisioning and real-media upload remain blocked pending those separate gates.

No merge, cloud provisioning, service-account creation, bucket configuration, signed URL, media upload, Mux asset, database, deployment, or Production change is performed by this review-record update.

## 12. Acceptance criteria for Phase 4.9.8

- [x] Define the Preview GCS region, privacy baseline, and separation from Production.
- [x] Define least-privilege IAM roles and prohibit broad runtime storage roles.
- [x] Bind each sourceVersionId to an exact GCS generation and trusted full-file SHA-256.
- [x] Define proposed upload size, monthly intake, live storage, and concurrency guardrails.
- [x] Address encryption, audit visibility, versioning, soft delete, lifecycle, retention lock, takedown, and recovery.
- [x] Propose a monthly cost ceiling and distinguish budget alerts from a real spend cap.
- [x] Keep the checkpoint documentation-only and Preview-scoped.
- [x] Complete document-level technical validation against current official GCS IAM, precondition, signed URL, resumable upload, access-control, versioning, soft-delete, audit-log, and billing documentation (2026-12-07).
- [x] Complete assistant-prepared security design assessment and record residual risks/approval conditions (2026-12-07).
- [x] Owner approval of the USD $25/month GCS workload ceiling and proposed Preview intake quotas (2026-12-07).
- [ ] Legal/rights confirmation of region, soft-delete, retention, and takedown rules.
- [x] Independent security approval of the documented IAM and audit design recorded on 2026-12-07 (PR #24; no live configuration tested).
- [ ] Separate provisioning checkpoint and tested implementation.

**Checkpoint result: TECHNICAL DOCUMENTATION PASS; INDEPENDENT SECURITY DESIGN REVIEW APPROVED; LEGAL/RIGHTS CONFIRMATION AND IMPLEMENTATION TESTS PENDING; PROVISIONING BLOCKED.**


## 14. Phase 4.9.8.4 — legal/rights review readiness

**Prepared:** 2026-12-07  
**Result:** Review package prepared; authorized legal/rights approval remains pending.

The separate [Preview Legal and Rights Review Pack](./phase-4-9-8-4-legal-rights-review.md) defines per-work/version evidence, rights-grant scope, provider/location review, Mux processing-chain questions, retention/soft-delete/takedown decisions, UploadIntent rights-gate requirements, negative tests, and the required authorized approval record.

This package is a checklist, not legal advice or sign-off. No title, sourceVersionId, test asset, territory, licence term, provider-processing use, or real-media upload is cleared by preparing it. A qualified legal reviewer and authorized rights owner must complete and sign the required decisions. GCP provisioning and real-media upload remain blocked.


## 13. Official references

### Cloud Storage security and identity
- [Bucket locations](https://cloud.google.com/storage/docs/locations)
- [Uniform bucket-level access](https://cloud.google.com/storage/docs/uniform-bucket-level-access)
- [Public access prevention](https://cloud.google.com/storage/docs/public-access-prevention)
- [Cloud Storage IAM roles and permissions](https://cloud.google.com/iam/docs/roles-permissions/storage)
- [V4 signing process with Cloud Storage tools](https://cloud.google.com/storage/docs/access-control/signing-urls-with-helpers)
- [Service account credentials and signing permissions](https://cloud.google.com/iam/docs/service-account-creds)
- [Service account permissions and the residual power of signBlob](https://cloud.google.com/iam/docs/service-account-permissions)
- [Data encryption options](https://cloud.google.com/storage/docs/encryption)
- [Customer-managed encryption keys](https://cloud.google.com/storage/docs/encryption/customer-managed-keys)

### Object integrity, recovery, retention, and lifecycle
- [Object Versioning](https://cloud.google.com/storage/docs/object-versioning)
- [Request preconditions, including generation-match 0](https://cloud.google.com/storage/docs/request-preconditions)
- [XML API generation query parameter](https://cloud.google.com/storage/docs/xml-api/reference-headers)
- [Signed URLs](https://cloud.google.com/storage/docs/access-control/signed-urls)
- [Resumable uploads and session URIs](https://cloud.google.com/storage/docs/resumable-uploads)
- [Soft delete](https://cloud.google.com/storage/docs/soft-delete)
- [Bucket Lock and retention policies](https://cloud.google.com/storage/docs/bucket-lock)
- [Object Lifecycle Management](https://cloud.google.com/storage/docs/lifecycle)
- [Cloud Audit Logs for Cloud Storage](https://cloud.google.com/storage/docs/audit-logging)

### Billing and cost controls
- [Cloud Storage pricing](https://cloud.google.com/storage/pricing)
- [Create and manage Cloud Billing budgets](https://cloud.google.com/billing/docs/how-to/budgets)
- [Manage spend cap budgets and eligible services](https://cloud.google.com/billing/docs/how-to/budgets-spend-caps)
