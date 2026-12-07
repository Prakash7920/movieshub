# Phase 4.9.8.4 — Preview Legal and Rights Review Pack

**Status:** REVIEW PACKAGE PREPARED — LEGAL/RIGHTS DECISION PENDING  
**Prepared:** 2026-12-07  
**Environment:** NexaFilm Preview only  
**Storage design under review:** Google Cloud Storage Standard, `asia-south1` (Mumbai)  
**Ingest/delivery provider under review:** Mux Video  
**Change boundary:** Documentation only. This pack does not approve any title, establish ownership, authorize a licence, provision cloud resources, or permit real-media upload.

## 1. Purpose and required disposition

This pack collects the decisions that an authorized legal/rights owner must make before NexaFilm accepts real source media into Preview or sends any source to Mux.

This is a review checklist, not legal advice or a legal opinion. NexaFilm must obtain advice and written approval from a qualified legal reviewer for the jurisdictions and agreements that actually apply.

**Current disposition: BLOCKED.** No title or source version is cleared by this document. Blank fields and unchecked boxes are intentional. Do not interpret a technical or security approval as legal/rights approval.

## 2. Review roles and decision authority

| Role | Required responsibility | Named approver / status |
|---|---|---|
| Legal reviewer / counsel | Determine applicable law, review rights grants, location/transfer, retention, takedown, and contractual terms | **PENDING — name, organization, date and evidence reference required** |
| Rights owner / authorized licensor | Confirm authority to grant each required right for the exact work/version and territory/term | **PENDING — name, authority evidence and date required** |
| NexaFilm content reviewer | Verify evidence against the exact sourceVersionId; record an approve/reject decision | **PENDING — named reviewer required** |
| Security reviewer | Confirm approved storage, access, audit and deletion controls are reflected in the implementation | Independent design review recorded separately; live implementation checks remain pending |
| Operations owner | Confirm takedown, expiry, deletion and evidence-preservation procedures can be executed | **PENDING — named owner required** |

The same person must not silently act as both the rights grantor and the sole independent approver. Record any role overlap and the reason it is accepted.

## 3. Rights clearance — one exact work and version at a time

For every proposed title, episode, trailer, promotional clip, artwork package or other media item, complete a separate record. Approval for one work, cut, language, territory or licence term does not automatically approve another.

### 3.1 Work and source identity

| Required field | Value |
|---|---|
| Work / title and internal content ID | **PENDING** |
| Work type and version / cut / language | **PENDING** |
| SourceVersionId | **PENDING — must be the immutable application ID** |
| Source filename as supplied (evidence only; not a storage key) | **PENDING** |
| Expected byte length | **PENDING** |
| Trusted SHA-256 after upload verification | **PENDING — must match the exact bytes reviewed** |
| GCS bucket / object name / generation | **PENDING — do not create before authorization** |
| Rights evidence reference(s) and secure evidence location | **PENDING** |
| Rights reviewer and decision timestamp | **PENDING** |

Do not issue a Mux ingest URL until the source's identity is fixed and the rights decision is approved for that exact version. A replacement, re-edit, new language track, changed soundtrack, or new source file creates a new sourceVersionId and requires a fresh rights decision.

### 3.2 Rights grant matrix

The rights owner / counsel must mark each row **APPROVED**, **REJECTED**, or **NOT APPLICABLE**, cite the operative contract clause or evidence, and state any restrictions.

| Right / scope | Decision | Evidence / clause / restriction |
|---|---|---|
| Authority and chain of title: licensor owns or is authorized to grant the rights | **PENDING** | |
| Reproduction, server-side storage and technical copies | **PENDING** | |
| Upload to GCS and storage in Mumbai, India | **PENDING** | |
| Transfer to Mux and processing for ingest, transcoding and rendition creation | **PENDING** | |
| Hosting and delivery / communication to the public through the approved service | **PENDING** | |
| Territories / countries permitted | **PENDING** | |
| Licence start, expiry and renewal conditions | **PENDING** | |
| Distribution window, exclusivity and platform restrictions | **PENDING** | |
| Languages, subtitles, captions, dubbing and alternate audio | **PENDING** | |
| Music, lyrics, master recordings, score and other embedded audio rights | **PENDING** | |
| Performers, talent, voice, appearance, releases and publicity permissions | **PENDING** | |
| Artwork, posters, stills, logos, fonts and third-party embedded materials | **PENDING** | |
| Trailers, clips, thumbnails, promotional excerpts and marketing use | **PENDING** | |
| Editing, cropping, aspect-ratio conversion, encoding and technical adaptation | **PENDING** | |
| Sublicensing / service-provider permissions for GCS, Mux and relevant subprocessors | **PENDING** | |
| Restrictions, injunctions, disputes, claims, holds or pending takedowns | **PENDING** | |
| Required attribution, notices, credit placement or territory-specific limitations | **PENDING** | |
| Rights expiry / revocation notification contact and response time | **PENDING** | |

A licence that permits public exhibition but does not permit the required storage, reproduction, technical processing or third-party service-provider use is not sufficient for this pipeline. Counsel must determine which rights and permissions are required for each use case.

### 3.3 Rights evidence quality

The reviewer must inspect the operative signed agreement or other reliable evidence, not rely only on an uploader's checkbox or informal statement. Evidence should identify the work/version and the grantor, show the grantor's authority, define permitted uses, territories and term, and disclose relevant exclusions and conditions.

Record an evidence hash or immutable evidence reference where practicable. Store contracts and identity documents in a restricted evidence store separate from public application assets. Do not place confidential contracts, personal identity documents, or sensitive rights evidence in GitHub issues, PR comments, source code, or broadly accessible logs.

## 4. Geography, providers and processing chain

The technical decision is GCS Standard in `asia-south1` (Mumbai) for Preview source staging. This does not by itself establish legal suitability for a title, contributor record, contract, or any personal data.

The legal reviewer must confirm, based on the actual provider terms and processing configuration in force at the time of approval:

- Whether storage of source masters and related metadata in Mumbai is permitted by the relevant licence, contract and applicable law.
- What data GCS stores in the selected location and which service metadata, logs, support records, backups or control-plane data may be handled elsewhere.
- Where Mux receives, stores, transcodes, logs, backs up and delivers source files and renditions for the account and service configuration actually selected.
- Whether Mux and GCS terms permit the intended processing, service-provider access, subcontractors and downstream delivery.
- Whether applicable agreements require a data processing addendum, cross-border transfer mechanism, notice, consent, security schedule, audit right or other contractual commitment.
- Whether contributor/uploader information, reviewer identities, rights evidence and audit records contain personal data and need separate notices, access rules, retention periods or deletion procedures.
- Whether any contractual commitment about residency, exclusivity, confidentiality, territorial restrictions or deletion conflicts with the proposed Preview workflow.

**Evidence required:** provider contract / order form, applicable data-processing terms, current subprocessor disclosures, selected account/region configuration, and written counsel decision. Do not infer Mux processing location from the GCS bucket location.

## 5. Retention, soft delete, expiry and takedown

The technical policy proposes Object Versioning and records a seven-day default soft-delete setting for supported GCS buckets, subject to confirmation of the actual effective bucket configuration. It does not enable a locked retention policy. Neither setting is a legal retention decision.

Legal/rights approval must record:

| Question | Required decision |
|---|---|
| Ordinary source-master retention period and event that starts the clock | **PENDING** |
| Retention after licence expiry, termination, revocation or dispute | **PENDING** |
| Whether source masters may be retained for audit/evidence after playback rights end | **PENDING** |
| Whether GCS soft-delete duration is compatible with urgent takedown obligations | **PENDING** |
| Treatment of noncurrent GCS generations and soft-deleted generations | **PENDING** |
| Treatment of Mux originals, encoded renditions, thumbnails, captions, manifests and delivery caches | **PENDING** |
| Treatment of logs, backups, evidence records and provider support copies | **PENDING** |
| Legal hold authority, scope, release process and evidence preservation | **PENDING** |
| Whether any unlocked or locked retention policy is required; who may approve a lock | **PENDING — no lock is authorized here** |
| Target time to block ingest/playback and target time to complete deletion/quarantine | **PENDING** |

A takedown procedure must separately handle (1) disabling new ingest and playback, (2) stopping URL issuance and retries, (3) identifying exact GCS generations and Mux asset/rendition IDs, (4) preserving evidence where legally required, and (5) carrying out approved deletion/quarantine across provider copies and caches. A signed URL already issued may remain usable until its expiry; the operational response must account for that limitation.

Do not promise immediate physical erasure where soft delete, versioning, provider backups, caches, legal holds or contractual retention may apply. Counsel must approve the actual representation made to rights holders and users.

## 6. UploadIntent and rights-gate requirements

Before any real source upload is authorized, the application workflow must enforce these conditions:

1. Create a draft work/version record and a unique UploadIntent; do not expose an upload capability while rights status is pending.
2. Collect evidence references and bind the review to the exact work/version and intended sourceVersionId.
3. Require an authorized human rights reviewer to approve or reject the exact version. Store reviewer identity, timestamp, decision, evidence references, applicable territories, permitted uses, licence start and expiry, restrictions and reason.
4. Reject approval when required evidence is absent, unreadable, expired, inconsistent with the work/version, or does not grant the required provider-processing or distribution rights.
5. Recheck the rights status and expiry immediately before Mux ingest URL issuance and before any retry or renewal.
6. Bind the approved sourceVersionId to the exact GCS generation, byte length and verified SHA-256. Any source replacement or material change invalidates the previous approval for the new version.
7. Prevent uploader self-approval where the uploader is also the sole rights approver. Keep an auditable exception process for demonstrable operational necessity.
8. On expiry, revocation, dispute or takedown, block new ingest, URL renewal and playback according to the approved response policy; retain the decision and evidence audit trail.
9. Do not let an admin bypass the rights gate silently. Any emergency override needs a named actor, documented reason, second-person approval and an immutable audit event.
10. Keep rights evidence access separate from ordinary creator, upload, playback and support permissions.

The corresponding application implementation and negative tests are not part of this documentation-only checkpoint.

## 7. Required negative tests before real-media acceptance

| Test | Expected result | Status |
|---|---|---|
| Rights decision missing | Upload authorization refused | **NOT RUN** |
| Rights decision rejected | Upload authorization refused | **NOT RUN** |
| Licence expired | New ingest URL and retry refused | **NOT RUN** |
| Territory not included | Distribution / ingest gate refuses the prohibited territory/use | **NOT RUN** |
| Provider processing not permitted | Mux ingest refused | **NOT RUN** |
| Rights evidence belongs to a different work/version | Approval cannot be reused | **NOT RUN** |
| Source bytes or GCS generation changed | Existing approval cannot authorize the new source version | **NOT RUN** |
| Takedown / dispute flag active | New ingest, URL renewal and playback are blocked | **NOT RUN** |
| Uploader attempts sole self-approval | Approval blocked or routed to authorized independent reviewer | **NOT RUN** |
| Admin override without required second approval | Override refused and audit event recorded | **NOT RUN** |

Use only synthetic or separately rights-cleared test media after the legal reviewer has confirmed that the test asset and its usage are permitted. Never use a commercial title as a “test asset” merely because the file is accessible.

## 8. Approval record — must be completed by authorized people

No blank field below may be treated as implicit consent or approval.

| Decision | Status | Approver | Date | Evidence / comments |
|---|---|---|---|---|
| GCS Mumbai location suitability | **PENDING** | | | |
| Mux processing, storage, transfer and subprocessor terms | **PENDING** | | | |
| Rights grants for each exact work/version | **PENDING** | | | |
| GCS soft-delete and source retention schedule | **PENDING** | | | |
| Mux rendition/cache and downstream deletion schedule | **PENDING** | | | |
| Takedown, dispute and legal-hold procedure | **PENDING** | | | |
| Required notices, consents and contractual documents | **PENDING** | | | |
| Final legal/rights authorization to accept the named Preview test asset | **PENDING** | | | |

**Legal/rights gate outcome:** `BLOCKED — AWAITING AUTHORIZED REVIEW`

To clear this gate, the authorized legal/rights owner must complete the relevant decisions, attach or reference the supporting evidence in the restricted evidence system, and sign/date the final approval record. Any rejected, restricted or unresolved item keeps the affected work/version blocked. A blanket project-level approval must not replace per-work/version rights clearance.

## 9. Relationship to Phase 4.9.8 security review

The independent security design review recorded on PR #24 approved the written Preview IAM/trust-boundary design, including the documented `iam.serviceAccounts.signBlob` residual risk. That security approval is separate from this legal/rights review.

The following remain separate implementation/provisioning gates even after legal approval:
- in-transfer 5 GiB limit and application quota tests;
- generation-pinned signed GET, query-tamper and expiry tests;
- GCS Data Access and signing audit verification;
- public-access negative tests;
- recovery/takedown tabletop and implementation verification;
- explicit, separate GCP Preview provisioning approval.

## 10. Checkpoint acceptance

- [x] Legal/rights questions and required decision owners identified.
- [x] Rights evidence and exact work/version review fields defined.
- [x] Provider geography, Mux processing chain, retention, soft delete, takedown and legal-hold questions documented.
- [x] UploadIntent rights-gate requirements documented.
- [x] Negative test cases and approval record prepared.
- [ ] Qualified legal reviewer named and review completed.
- [ ] Rights owner / licensor authority and exact work/version evidence accepted.
- [ ] Mumbai location and GCS/Mux processing chain approved.
- [ ] Retention, soft-delete, deletion, takedown and legal-hold rules approved.
- [ ] A specific Preview test asset is cleared for the exact proposed test use.
- [ ] Legal/rights gate formally marked PASS by the authorized approver.

**Checkpoint result: REVIEW PACKAGE PREPARED; LEGAL/RIGHTS APPROVAL NOT RECEIVED; REAL-MEDIA UPLOAD AND GCP PROVISIONING REMAIN BLOCKED.**
