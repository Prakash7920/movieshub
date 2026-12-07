# Phase 4.9.8 — GCS Preview Bucket Security Policy and Cost Ceiling

**Status:** Owner approved Preview budget and intake limits; legal and security confirmation required before provisioning  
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
- A proposed **USD $25/month Google Cloud storage-workload ceiling**, with restrictive Preview intake quotas and billing alerts. This is an operational policy target, **not a GCS-enforced spend cap**.

This policy is a design proposal. The $25 ceiling, object-size limits, soft-delete setting, retention schedule, and deletion procedure require owner approval and legal review before any resource is provisioned or any real media is uploaded.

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
| Upload service identity | Create new objects for a server-authorized UploadIntent; use resumable-upload permissions only if the chosen upload protocol needs them | Read/list objects, overwrite existing source keys, delete objects, change bucket policy, change versioning/retention |
| Source verification / Mux URL signer | Read the exact object generation needed for trusted SHA-256 verification and the approved Mux ingest URL | Create, overwrite, delete, list all objects, change bucket settings |
| Rights reviewer | Review rights evidence and approve/reject a specific sourceVersionId in the application | Direct bucket access; upload service credentials; ability to generate ingest URLs |
| Mux | No GCS service-account credential; receives only a short-lived, read-only, generation-pinned signed URL after approval | Bucket IAM membership, write access, broad or permanent object URL |
| Break-glass storage operator | Time-limited, separately approved recovery/deletion and bucket administration | Routine application use; shared service credentials |

Use `roles/storage.objectCreator` only as a possible starting point for a create-only uploader; verify the actual permission set against the selected upload protocol. It does not grant object read, overwrite, or delete permissions. For the signer, prefer a small custom role limited to `storage.objects.get` rather than `roles/storage.objectViewer` if listing is not required. The application should never use `roles/storage.objectUser`, `roles/storage.objectAdmin`, `roles/storage.editor`, or `roles/storage.admin` as its routine runtime identity.

The bucket's IAM policy must not grant `allUsers` or `allAuthenticatedUsers`. Enforced Public Access Prevention and Uniform Bucket-Level Access are required together. Do not grant service-account key creation to the application runtime; prefer managed workload identity where the hosting environment supports it. Any key-based signing exception must be separately reviewed, stored in a secret manager, rotated, and excluded from logs and client bundles.

## 4. Immutable source identity and upload integrity

The authoritative lineage tuple is:

`sourceVersionId + bucket + objectName + generation + byteLength + sha256`

Rules:

1. Allocate a random, non-reusable object name for each UploadIntent. Never derive storage paths from an untrusted filename.
2. Create the object with a generation-match precondition of `0` (create only if no live object exists at that name). Fail closed on precondition failure; allocate a new object name rather than retrying with overwrite semantics.
3. After upload completion, read the exact object generation and calculate a full-file SHA-256 in trusted server-side code. Do not trust a browser-supplied digest or an ETag as the full-file digest.
4. Persist the returned GCS `generation` as the provider version identifier and bind it immutably to the application's `sourceVersionId`. Also record byte length, detected media type, verification result, upload intent, and timestamps.
5. All verification and Mux reads must name the exact generation. Never resolve “latest object at this key” after the sourceVersionId is created.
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
| Upload URL/session lifetime | Short-lived; target 60 minutes where compatible with the selected resumable-upload flow |
| Mux ingest URL | Read-only, pinned to the approved generation, target expiry 60 minutes; renew only after rechecking rights and source identity |

Enforce limits before issuing upload authorization and again after upload completion using trusted byte counts. Reject over-limit uploads and clean up incomplete upload sessions under a separately tested procedure. A signed URL or resumable session URI is a bearer capability: never expose it in logs, analytics, support tickets, or persistent client storage.

Before real-media upload, test the maximum size and URL-expiry behavior with a synthetic or rights-cleared asset. If Mux cannot reliably fetch a source within the proposed URL lifetime, adjust the lifetime only after a documented Preview test; do not turn the URL into a permanent public link.

## 6. Encryption, logging, and operational visibility

- Rely on GCS's standard Google-managed encryption at rest for the initial Preview bucket. Consider CMEK only if legal, contractual, or security requirements justify the added key lifecycle and operational dependencies.
- Require HTTPS/TLS for all upload, verification, signing, and object-read requests.
- Enable Cloud Audit Logs Data Access visibility for the bucket's relevant object read/write activity, after estimating log volume and charges. Retain the application audit trail even when provider logs are available.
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

Object Versioning and soft delete can both preserve additional data and increase storage cost. Object Versioning does not protect against deletion of the entire bucket; soft delete is the recovery control for deleted buckets where supported.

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

### 8.1 Proposed budget

**Owner-approved ceiling: USD $25 per calendar month for the dedicated Preview GCS workload**, including Standard storage, noncurrent/soft-deleted versions, operations, logging, and GCS network transfer associated with Mux ingest. Taxes and any separate Mux subscription, encoding, or delivery charges are outside this GCS-only amount and require their own budget review.

This is a deliberately small initial test envelope. Recalculate with the Google Cloud Pricing Calculator for `asia-south1` using measured asset sizes, retained generations, request volume, log volume, and Mux ingest egress before provisioning. Do not treat a storage-only estimate as the complete cost.

### 8.2 Alert thresholds

Create a monthly Cloud Billing budget scoped to the dedicated Preview project and Cloud Storage service, with notifications at:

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

**Owner approval recorded — 2026-12-07:** Approved the USD $25 per calendar month GCS Preview workload ceiling and the proposed initial Preview intake limits in Section 5: maximum 5 GiB per source object, 20 GiB new source intake per calendar month, 50 GiB live source storage, 2 concurrent active UploadIntents, and 10 active or pending UploadIntents per calendar month. The one-UploadIntent/one-object/one-source-version rule is also approved as the intended Preview control. The 60-minute URL/session lifetimes remain targets to validate in testing, not a guarantee of service behavior.

This approval is limited to the GCS Preview policy and application-level guardrails. It does not create a Cloud Billing budget, hard spend cap, Google Cloud project, bucket, service account, key, or storage configuration. It does not approve Mux subscription, encoding, or delivery costs; those remain separately budgeted. Billing alerts remain advisory and small overruns remain possible.

The following gates remain open before provisioning or real-media upload:

Before a later provisioning checkpoint can begin, all of the following must be recorded:

- [x] Owner approved the USD $25/month GCS workload ceiling and proposed Preview intake quotas on 2026-12-07 (policy approval only; no billing resource created).
- [ ] Legal/rights owner confirms Mumbai location suitability and source retention/takedown requirements.
- [ ] Owner approves the initial soft-delete duration and confirms whether it conflicts with takedown obligations.
- [ ] Security review approves the bucket IAM matrix, identity separation, public access prevention, and audit logging.
- [ ] Synthetic or rights-cleared test asset and Mux ingest test plan are identified.
- [ ] Upload limits, generation-pinned reads, SHA-256 verification, URL lifetimes, and takedown flow have explicit acceptance tests.
- [ ] Actual Google Cloud and Mux costs are calculated separately; the GCS budget notification recipients and pause operator are identified.

**No cloud project, bucket, service account, key, budget, billing link, storage configuration, media upload, or Production change is authorized by this document.**

## 10. Acceptance criteria for Phase 4.9.8

- [x] Define the Preview GCS region, privacy baseline, and separation from Production.
- [x] Define least-privilege IAM roles and prohibit broad runtime storage roles.
- [x] Bind each sourceVersionId to an exact GCS generation and trusted full-file SHA-256.
- [x] Define proposed upload size, monthly intake, live storage, and concurrency guardrails.
- [x] Address encryption, audit visibility, versioning, soft delete, lifecycle, retention lock, takedown, and recovery.
- [x] Propose a monthly cost ceiling and distinguish budget alerts from a real spend cap.
- [x] Keep the checkpoint documentation-only and Preview-scoped.
- [x] Owner approval of the USD $25/month GCS workload ceiling and proposed Preview intake quotas (2026-12-07).
- [ ] Legal/rights confirmation of region, soft-delete, retention, and takedown rules.
- [ ] Security approval of IAM and audit design.
- [ ] Separate provisioning checkpoint and tested implementation.

**Checkpoint result: OWNER BUDGET/INTAKE APPROVAL RECORDED; LEGAL + SECURITY APPROVAL PENDING; PROVISIONING BLOCKED.**

## 11. Official references

### Cloud Storage security and identity
- [Bucket locations](https://cloud.google.com/storage/docs/locations)
- [Uniform bucket-level access](https://cloud.google.com/storage/docs/uniform-bucket-level-access)
- [Public access prevention](https://cloud.google.com/storage/docs/public-access-prevention)
- [Cloud Storage IAM roles](https://cloud.google.com/storage/docs/access-control/iam-roles)
- [Data encryption options](https://cloud.google.com/storage/docs/encryption)
- [Customer-managed encryption keys](https://cloud.google.com/storage/docs/encryption/customer-managed-keys)

### Object integrity, recovery, retention, and lifecycle
- [Object Versioning](https://cloud.google.com/storage/docs/object-versioning)
- [Soft delete](https://cloud.google.com/storage/docs/soft-delete)
- [Bucket Lock and retention policies](https://cloud.google.com/storage/docs/bucket-lock)
- [Object Lifecycle Management](https://cloud.google.com/storage/docs/lifecycle)

### Billing and cost controls
- [Cloud Storage pricing](https://cloud.google.com/storage/pricing)
- [Create and manage Cloud Billing budgets](https://cloud.google.com/billing/docs/how-to/budgets)
- [Manage spend cap budgets and eligible services](https://cloud.google.com/billing/docs/how-to/budgets-spend-caps)
