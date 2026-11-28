# NexaFilm — C3-I6 Human Content Moderation Workflow Specification v1

- **Checkpoint:** Phase 5.60 — C3-I6
- **Date:** 2026-11-28 (Asia/Kolkata)
- **Branch:** \`phase-5/consolidated-security-ops\`
- **Document role:** Concise functional scope and acceptance specification. This is not the implementation/recovery evidence report.\n- **Companion delivery report:** [C3-I6 implementation and operational validation](exact-asset-version-human-content-moderation-v1-2026-11-28.md).\n- **Status:** Implementation, automated validation and isolated test-database recovery PASS; real-content review and legal release remain separate gates.

## Purpose and boundary

C3-I6 creates a human moderation and internal classification workflow for one exact immutable \`MediaAssetVersion\`. It is a separate gate after (not a replacement for) the C3-I4 exact-revision rights decision and C3-I5 technical inspection decision.

The workflow stores metadata and restricted evidence references only. It does not fetch, stream, play, download, upload, transcode, or publish the media. The actual source must be inspected through a separately approved restricted process. An evidence reference or SHA-256 proves only a reference/integrity value; it does not prove that a human watched the work or that a legal classification is correct.

## Recorded content review

An active ADMIN/SUPERADMIN may submit one pending review for a specific asset version. The server copies the source checksum and the title/language/runtime/release-year/content-type snapshot from the linked immutable submission revision. It computes a canonical metadata SHA-256; clients cannot supply the snapshot facts.

The submission stores:
- restricted inspection-evidence reference and SHA-256;
- content policy version and inspection completion timestamp;
- internal proposed rating: U, U/A 7+, U/A 13+, U/A 16+, or A;
- controlled content descriptors;
- exact source SHA-256 and revision metadata snapshot;
- submitter identity and a PENDING state.

The evidence reference must be a restricted vault-style identifier, not a public URL or filesystem traversal. Private evidence references are not copied into general audit metadata.

## Independent human decision

A different active administrator records exactly one terminal decision:
- **APPROVED:** requires attestations that the actual content was inspected, prohibited-content screening is complete, context/safety was assessed, classification/descriptors are accurate, metadata matches, and accessibility metadata was reviewed.
- **NEEDS_CHANGES:** requires a reason; the record is terminal and the same immutable asset version cannot be re-reviewed. A new identifiable asset version must pass the rights, technical and content gates again.
- **REJECTED:** requires a reason and moves the exact asset version to REJECTED.

The initial creator pilot excludes A-rated content. A-rated records may be documented for triage but cannot be approved. This implementation's rating is internal proposed classification data, not a public rating and not a substitute for the legal review of NexaFilm's publisher/intermediary status or the applicable Indian classification requirements.

## Fail-closed database and application rules

The C3-I6 migration history is append-only. The already-applied `20261128150000_media_content_review` file is restored to its original applied version; all subsequent state-guard/idempotency corrections live in new numbered migrations.

- Content review is allowed only from a private, validated asset in READY_FOR_REVIEW with an APPROVED C3-I5 technical decision, a completed/consumed matching UploadIntent, an approved exact submission revision, and a current effective C3-I4 rights approval matching language, territory and media role.
- The C3-I4 rights decision is rechecked at review submission and at the final moderation decision. An expired, superseded, withdrawn, mismatched or incomplete rights decision blocks the operation.
- The review record is one-to-one with MediaAssetVersion. Evidence, proposed rating, descriptors, checksum, metadata snapshot and submitter cannot be edited after creation; a decision is immutable.
- The database verifies exact asset/revision facts, reviewer separation, active admin roles, current rights scope and all required approval attestations. Same-state asset updates are no-ops; CONTENT_APPROVED can only be entered from READY_FOR_REVIEW with the matching APPROVED review, and a content-approved asset can only move into takedown. A database trigger prevents direct asset state changes to CONTENT_APPROVED or content-rejected without the matching review decision. The corrective C3-I6 state-guard migration reattaches the asset state-machine trigger and makes CONTENT_APPROVED reachable only from READY_FOR_REVIEW with its matching APPROVED review; approved assets can only proceed to takedown.
- Approval advances only the exact asset to **CONTENT_APPROVED**. The route checks whether the database decision trigger has already advanced the state and performs an explicit transition only when needed, avoiding same-state writes. It does not create a Movie, activate catalogue visibility, issue a playback grant, enable a provider, create an upload URL, or authorize publication or monetisation.
- Audit events are written in the same transaction as each decision. Audit metadata contains decision facts and evidence hashes, not restricted evidence reference paths or confidential review notes.
- Admin GET/POST/PATCH routes use same-origin and bounded-JSON checks, private no-store responses, IP/user rate limits and role checks.

## Acceptance criteria

1. The queue contains only exact immutable asset versions with current rights clearance and independent technical approval.
2. Evidence and metadata snapshots are server-derived or validated, source hash-bound, immutable and one-to-one per asset version.
3. Review submitter and final reviewer are different active administrators.
4. Approval requires all six explicit attestations and cannot approve A-rated content in the initial pilot.
5. Needs-changes/rejection decisions require a reason; terminal decisions and evidence cannot be rewritten.
6. Direct database/application transitions cannot bypass the content decision.
7. Every submit/decision writes an atomic audit event without leaking private evidence references.
8. Isolated integration tests, fresh PostgreSQL migration chain, TypeScript, production build and browser E2E pass.
9. No live content, public playback, provider, Production database, PR merge, or publication action is used as test evidence.

## Operational and legal limitations

No production-quality review console for opening source content is introduced. No moderation vendor, automated classifier, child-safety reporting integration, public complaints/appeals intake, statutory grievance route, trained reviewer roster, legal classification opinion, viewer age-control/parental-control implementation, or release process is established by this checkpoint. These are separate roadmap and owner/legal decisions.

No genuine film is approved by automated tests. Test fixtures are synthetic and restricted to local isolated CI PostgreSQL.
