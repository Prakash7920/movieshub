# Phase 4.9.6 — Immutable Source-Staging and Mux Prerequisite Readiness

**Status:** BLOCKED — implementation prerequisites not present or not verifiable  
**Date:** 2026-12-07  
**Repository examined:** `Prakash7920/movieshub`, default branch `main`  
**Scope:** Read-only repository and integration-prerequisite assessment  
**Related design:** [Phase 4.9.5 Mux Preview integration contract](https://github.com/Prakash7920/movieshub/pull/21)  
**Change boundary:** This report is documentation only. No credentials, provider resources, media, database, application code, deployment, or Production setting was created or changed.

## 1. Executive result

The current default branch is not ready for a safe Mux Preview integration.

The repository contains:
- generic, optional storage environment fields;
- an existing per-movie licence record and an administrator review workflow;
- a movie metadata `videoUrl` field;
- a README that explicitly states that the repository currently contains sample metadata and playback remains disabled pending rights and secure delivery.

The inspected default branch does **not** establish the prerequisite chain required by the Phase 4.9.5 contract:
1. immutable private source staging;
2. trusted server-side byte hashing and immutable object-version capture;
3. an UploadIntent bound to an exact source version and rights decision;
4. persisted source-version-to-rendition mapping;
5. a separate Mux Preview configuration and credentials;
6. server-only Mux ingest, verified webhook processing, and signed-playback token service.

The previously completed Phase 4.8 discussion/checkpoint is not represented by matching source-version/rendition models in the currently inspected `main` Prisma schema. This finding is scoped to the inspected branch; it does not claim that unmerged work in another local environment does not exist.

## 2. Evidence from the repository

### 2.1 Storage configuration — FAIL

Files inspected:
- `lib/env.ts` — blob SHA `8f6a8760cc063df7c741bd36f578e500eb36f5b7`
- `.env.example` — blob SHA `53886f1f8e6f104eeabaeea0dbb6dccfe7c729d0`

Findings:
- `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY`, and `STORAGE_SECRET_KEY` exist only as optional fields in the server environment schema.
- These storage settings are not included in the checked-in `.env.example`.
- No repository evidence was found for a storage client, private staging implementation, upload route, presigned-upload flow, immutable object-version capture, or trusted media-checksum process.
- The generic variables alone do not prove that a bucket exists, is private, is versioned, or is reachable by the Preview runtime.

Required before PASS:
- Select the source-staging storage service and region;
- create a dedicated Preview-only private bucket/container;
- prove versioning and overwrite/deletion protections appropriate to the approved retention policy;
- configure a least-privilege server identity;
- implement a server-side read/verification path that records the immutable object version, trusted SHA-256, byte length, and detected media type;
- verify that source URLs are time-limited, read-only, and never logged.

### 2.2 Immutable source-version and rendition persistence — FAIL on main

File inspected:
- `prisma/schema.prisma` — blob SHA `9e66f995b7ffaaa47acd268029d128451e42dd21`

Findings:
- The inspected schema contains a `Movie.videoUrl` string but no `UploadIntent`, `SourceVersion`, `MediaRendition`, or provider-asset binding model.
- No durable field or relation in this schema establishes the immutable storage object version and server-computed source hash for a particular rendition.
- No uniqueness constraints in the inspected schema enforce one provider asset to one exact source version.
- The original movie URL field is not a substitute for a versioned source object or immutable rendition lineage.

Required before PASS:
- Reconcile the Phase 4.8 isolated-test model with the actual application schema;
- preserve historical lineage and avoid reusing or overwriting a rendition binding;
- enforce uniqueness and transaction boundaries for source-version/provider-asset associations;
- add isolated PostgreSQL tests for duplicate ingest, changed hash, changed object version, failed ingest, and re-ingest.

No migration was created in this checkpoint.

### 2.3 UploadIntent and rights-to-version binding — FAIL

Files inspected:
- `app/api/admin/licenses/route.ts`
- `components/admin/admin-licenses.tsx`
- `prisma/schema.prisma`

Existing controls:
- Admin-only licence write/review endpoints;
- owner, licence dates and ISO country scopes;
- new or edited licences are set to `PENDING`;
- an ACTIVE decision requires a confirmation and an agreement reference;
- reviewer user ID and review timestamp are appended to licence notes;
- rejected or changed licence details prevent the normal publish state.

Gaps:
- The licence is associated with a movie, not an immutable source version.
- The UI records an agreement reference and a human confirmation; no separately managed evidence artifact/version is bound to the precise file hash in the inspected schema.
- Reviewer identity/time in a free-form notes field is not a structured, immutable rights-review decision record.
- No UploadIntent state machine or ingest authorization endpoint was found.
- No code path was found that checks all rights conditions before an Mux API request, because no Mux adapter exists.

Required before PASS:
- A server-managed UploadIntent must reference one exact source version;
- evidence reference/hash, reviewer identity, decision time, rights scope, permitted use, territory and expiry must be persisted as structured review data;
- every ingest attempt must re-evaluate the active approval for that exact source version;
- missing, expired, rejected, revoked, mismatched or unknown data must fail closed.

### 2.4 Mux dependencies and Preview environment — FAIL / NOT VERIFIED

Files inspected:
- `package.json` — blob SHA `efc8def5e0d22b37a0dff9a4c8d645554005518a`
- `lib/env.ts`
- `.env.example`

Findings:
- No Mux SDK dependency is present in the checked-in package manifest.
- No Mux token ID/secret, signing-key ID/private key, or webhook signing-secret fields are defined in the inspected environment schema or example file.
- A generic `MEDIA_SIGNING_SECRET` exists as an optional field, but it is not a substitute for the Mux environment-specific webhook secret and playback signing key.
- No Mux server adapter, webhook route, asset-status verification, or backend playback-token endpoint was found.
- The repository does not establish separate Preview and Production Mux environments.

Account-state limitation:
- This read-only repository review did not sign in to a Mux account. It therefore cannot prove whether an external Mux account or environment exists. It can only state that no Mux configuration is represented in the inspected repository files.

Required before PASS:
- The account owner creates/identifies a dedicated Mux Development/Preview environment;
- store Preview-only credentials in the Preview secret manager;
- do not expose these credentials to client bundles or use Production signing keys in Preview;
- register a Preview webhook endpoint and store its unique signing secret;
- verify environment isolation without reading or printing secret values.

### 2.5 Existing playback and catalogue boundary — PARTIAL / NOT ENABLED

Files inspected:
- `README.md`
- `app/api/movies/route.ts`
- `prisma/schema.prisma`

The README says the repository contains sample metadata and playback remains disabled pending legal rights and secure delivery. The catalogue route filters by active licence dates and allowed country, which is useful for catalogue visibility, but it does not establish that a rendition is ready, tied to an approved immutable source version, or eligible for playback.

Do not enable `videoUrl` playback or expose a Mux playback ID from catalogue APIs as a shortcut.

## 3. Current acceptance matrix

| Requirement | Result | Reason |
|---|---|---|
| Private Preview source bucket/container | FAIL | No implemented or verified storage resource |
| Object versioning/immutability | FAIL | Not proven by code/config |
| Trusted server-side SHA-256 | FAIL | No media hashing pipeline |
| Exact source-version model on main | FAIL | Model absent from inspected schema |
| UploadIntent bound to source and rights decision | FAIL | Model/endpoint absent |
| Rights approval workflow | PARTIAL | Per-movie licence controls exist; not bound to file version |
| Mux Preview environment | NOT VERIFIED | External account not inspected; no repository config |
| Mux webhook and playback services | FAIL | Not implemented |
| Production isolation | PASS for this checkpoint | No Production resources or values accessed or changed |

## 4. Mux-specific prerequisites confirmed from official documentation

The following design assumptions in Phase 4.9.5 are consistent with current Mux documentation:

- Mux can create an asset by downloading a media file from an input URL; the server can therefore submit a short-lived read-only URL for a verified immutable staged source.
- Mux supports `signed` playback policies; public playback URLs would not be appropriate for restricted NexaFilm titles.
- Signed playback JWTs must be created server-side; the private signing key must not be exposed to clients.
- Webhook verification uses the `Mux-Signature` header, HMAC-SHA256 over timestamp + dot + raw request body, and a timestamp tolerance; the official SDK verifier is preferred.

Official references:
- [Mux Create Asset API](https://www.mux.com/docs/api-reference/video/assets)
- [Mux secure video playback](https://www.mux.com/docs/guides/secure-video-playback)
- [Mux webhook signature verification](https://www.mux.com/docs/core/verify-webhook-signatures)
- [Mux upload files directly](https://www.mux.com/docs/guides/upload-files-directly)

## 5. Required evidence for closing this checkpoint

Do not mark Phase 4.9.6 PASS until all of the following evidence exists:

1. A documented storage decision for source masters, including region, encryption, versioning, retention, private access, lifecycle and deletion/takedown controls.
2. A dedicated Preview staging resource, with access policy evidence and versioning verified.
3. A server-side test that streams a synthetic fixture, computes SHA-256 and byte length, and stores an immutable object-version identifier.
4. A test showing that replacing or re-uploading the same object key creates a distinct version and cannot mutate the previously approved source reference.
5. A structured source-version and UploadIntent persistence design reconciled to Phase 4.8 tests.
6. A structured rights evidence/review reference bound to the exact source version.
7. A documented Preview-only Mux environment and secret-name checklist, with the account owner confirming readiness without sharing secret values.
8. A no-secrets/no-Production configuration audit and explicit confirmation that playback remains disabled.

## 6. Change boundary and result

This assessment is read-only against the repository. No application files, Prisma migrations, databases, Preview or Production deployment variables, Mux account resources, Mux credentials, webhooks, or media assets were changed.

**Phase 4.9.6 result: BLOCKED.** The blockers are actual missing implementation/configuration evidence in the inspected default branch, not an issue that can be cleared by creating Mux credentials alone.

## 7. Next single checkpoint

**Phase 4.9.7 — Select the immutable private source-staging design.**

Compare viable source-storage options for Preview against versioning, immutable object identity, trusted checksum verification, private read access for Mux ingest, retention/takedown controls, India-region/data-residency needs, operational complexity, and monthly cost. Do not provision a bucket, add credentials, implement uploads, or touch Production during that decision checkpoint.
