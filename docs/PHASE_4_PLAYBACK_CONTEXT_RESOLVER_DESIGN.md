# NexaFilm Phase 4.3 — Trusted Playback Context Resolver Design

**Prepared:** 2026-12-06 (Asia/Kolkata)  
**Checkpoint:** Phase 4.3 — trusted playback-context resolver and data-dependency design  
**Status:** DESIGN PASS — implementation completed in Phase 4.5; see `docs/PHASE_4_PLAYBACK_CONTEXT_RESOLVER_IMPLEMENTATION.md`  
**Branch:** `rebuild/youtube-style-video-platform`  
**Scope:** Repository inspection and design only; no schema, route, secret, provider or delivery changes

## 1. Objective and boundary

Phase 4.2 added a pure playback policy function that accepts a `PlaybackAuthorizationContext`. That function intentionally does not query Prisma, authenticate a request, validate an unlisted share secret or decide whether a reviewer is authorized.

This checkpoint designs the trusted server-side resolver that will eventually assemble that context from current, authoritative sources.

It does **not**:
- change `prisma/schema.prisma`, create a migration or connect to a database;
- implement a Prisma context loader or a moderation/copyright workflow;
- create, store, reveal, rotate or verify an unlisted-share credential;
- add a playback API route, route handler, cache, player or provider adapter;
- issue a real grant, signed URL, cookie, bearer token or HLS resource;
- modify Preview, Production, secrets, billing, media storage or media bytes.

## 2. Current repository facts verified

### 2.1 Identity and account state
- `lib/security/api-session.ts` obtains the NextAuth server session and exposes `user.id` when the session has a valid subject. Its test-only injected-session path requires `NEXAFILM_TEST_MODE=true`.
- `lib/auth-options.ts` uses JWT sessions. Its callbacks check session revocation, current user existence, banned status, email verification and password-change time before retaining the JWT subject.
- `User` has `role`, `isBanned` and `isEmailVerified`. The current `Role` enum is only `USER`, `ADMIN` and `SUPERADMIN`; there is no explicit moderator or copyright-reviewer capability model.
- A session subject is identity evidence, not proof that every current account or content-policy gate still passes. The resolver must re-read current account state.

### 2.2 Video, asset and ownership state
- `Video` contains `channelId`, `visibility`, `status` and `publishedAt`.
- `VideoAsset` is currently one-to-one with `Video` through unique `videoId`. It has `storageObjectKey`, `providerAssetRef`, `playbackManifestRef`, `sourceSha256`, byte/media metadata and `status`.
- `Channel` has `ownerUserId` and `status`. The database relation binds the channel owner to the video owner.
- The existing asset model does not expose a dedicated immutable playback-rendition version or a source-upload-intent foreign key. `UploadIntent` separately records `objectVersion`, `sourceSha256`, `videoId` and lifecycle state. The relationship from a currently READY asset to its exact accepted source/derived rendition version must be made explicit before a provider grant can rely on version binding.
- `storageObjectKey`, `providerAssetRef` and `playbackManifestRef` are sensitive server-side values. They must never appear in the client projection.

### 2.3 Moderation and copyright data
- `ModerationCase` currently has `status`, `assignedToUserId`, `decidedByUserId`, free-text `decisionReason` and `resolvedAt`.
- Its statuses are `OPEN`, `REVIEWING`, `ACTIONED` and `DISMISSED`. None of those states by itself means “approved for playback.”
- `CopyrightClaim` has claimant details, evidence reference/hash, a status, free-text `responseReason`, `reviewedByUserId` and `resolvedAt`. Its statuses are `OPEN`, `NEEDS_INFORMATION`, `REVIEWING`, `RESOLVED` and `DISMISSED`. A resolved/dismissed claim does not encode whether the video is cleared, restricted or removed.
- `AdminAuditLog` stores actor, action, resource and JSON metadata, but the current schema does not enforce append-only behavior or define a typed playback-release decision.
- There is no `PlaybackReleaseDecision`, `VideoShareCredential`, `PlaybackGrant` or equivalent model. The inspected `app/api` tree has no moderation/copyright decision endpoint or playback route.

### 2.4 Existing token primitive
- `lib/security/tokens.ts` uses `randomBytes(32)` (256 bits) and returns a 64-character hex token plus its SHA-256 hash. This is a suitable cryptographic primitive for a future share secret.
- The token helper does not provide persistence, ownership, expiry, rotation, revocation, rate limiting, audit or authorization. Those must be designed separately.
- The existing helper name refers to one-time tokens; an unlisted share credential is reusable until expiry/revocation. Either extract a clearly named reusable bearer-secret helper or document the deliberate reuse of the same random/hash primitive.

## 3. Resolver trust boundary

### Trusted inputs
1. **Video identifier:** route parameter only; untrusted until the database query resolves an exact record.
2. **Viewer identity:** obtained inside the server request using the existing validated NextAuth server-session path. Never accept `viewerUserId`, `ownerUserId`, `channelId`, role or session-valid flags from JSON.
3. **Unlisted secret:** optional protected request-body/header input. It is a bearer credential and must be verified against a stored hash before it can influence the policy context. Never accept `unlistedShareCredentialValid` from the browser.
4. **Clock:** resolver-owned server time. Never accept `now` or publication/decision times from the client.
5. **Policy/release authority:** loaded from trusted persisted decisions and permission assignments, not a caller-provided `reviewerAuthorized` boolean.

### Resolver output

The only output intended for the Phase 4.2 policy function is a server-constructed `PlaybackAuthorizationContext` plus non-sensitive internal resolution metadata. It must include current video, asset, channel, owner and optional viewer state; current moderation and copyright `ALLOW/HOLD/REMOVE` decisions; and the result of the server-side unlisted credential check.

The resolver must never return a public DTO containing internal keys, provider references, raw secrets, credential hashes, reviewer evidence or decision metadata beyond what the application needs to authorize the request. The complete context is server-internal and must not be serialized to React props, logs, analytics, error payloads or browser storage.

## 4. Proposed resolution sequence

1. **Establish request identity.** Call the server session helper. Distinguish an anonymous request (no authenticated session) from an invalid/revoked session-shaped identity. Do not silently downgrade a present invalid session to anonymous playback. If a valid session has a user ID, load that user from PostgreSQL and recheck `isBanned` and `isEmailVerified`.
2. **Load the video aggregate.** Resolve the exact video ID and load its channel/owner and one current asset. Require the channel ID and owner relations to match. A missing record produces the same non-enumerating denial externally for private resources.
3. **Bind the current asset.** Require a matching `VideoAsset` in `READY` state with a well-formed SHA-256. Verify that its source hash and immutable provider/source version belong to the currently accepted upload and current derived playback rendition. The resolver may use internal object/provider references for this server-side verification, but it must not put them into the policy projection or client response.
4. **Load current moderation release.** Resolve the latest effective, non-superseded moderation playback decision for this video. Require explicit `ALLOW`, a non-empty policy version, reviewer identity, decision time and evidence of the decision actor's moderation-release authority. Missing, ambiguous, held, removed, revoked or superseded state denies.
5. **Load current copyright clearance.** Resolve the latest effective rights decision. Require explicit `ALLOW` and authorized reviewer evidence. Also check all linked claims: any `OPEN`, `NEEDS_INFORMATION` or `REVIEWING` claim blocks playback. `RESOLVED` or `DISMISSED` alone is not proof of clearance; the explicit rights-release decision remains required.
6. **Verify unlisted credential when applicable.** For `UNLISTED` and a non-owner viewer, validate the supplied secret as described in Section 6. Only the server-side result may populate `unlistedShareCredentialValid: true`. Public playback does not need a share credential; private playback remains owner-only under the current policy.
7. **Construct the policy context.** Map only the required fields to the Phase 4.2 types. Set `viewer: null` only for a genuinely anonymous request; for an invalid session/account, return a denial rather than silently using anonymous context. Set `moderationRelease` and `copyrightRelease` to `null` unless the trusted reads prove current release.
8. **Evaluate and recheck race-sensitive state.** Call `evaluatePlaybackAuthorization`. Do not call any delivery adapter on denial. For a future real adapter, recheck the decision/version identifiers and credential revocation state immediately before returning provider authorization; if the state changed during grant creation, revoke the provider grant where possible and return denial. Keep the grant lifetime bounded as already specified.
9. **Return minimal result.** A successful future API may return only a playback entry point and client-safe player configuration. It must never return the internal context, database keys, provider references, credential hash, raw share secret or source-media URL.

## 5. Moderation and copyright release-decision dependencies

The current workflow records are case-management evidence, not playback authorization decisions. Do not infer release from `ACTIONED`, `DISMISSED`, `RESOLVED`, a non-empty reason, an assigned reviewer or an admin role.

### 5.1 Typed release decision contract — proposed

Before the resolver can pass a release gate, the platform needs a typed, versioned decision record. One provider-neutral design is a single append-only `VideoPlaybackReleaseDecision` event stream with:
- `videoId`;
- `gateType`: `MODERATION` or `COPYRIGHT`;
- `decision`: `ALLOW`, `HOLD` or `REMOVE`;
- `policyVersion` and a stable `reasonCode` (not only free text);
- `decidedByUserId` and the authorized capability/policy evidence used at decision time;
- optional source `ModerationCase` or `CopyrightClaim` reference;
- `supersedesDecisionId` / decision sequence and `decidedAt`;
- optional restricted evidence reference/hash, never copied to the playback response.

The decision history should be append-only. A correction, re-review, appeal or release change creates a new event that supersedes the previous one; it does not silently rewrite an old decision. The resolver must find exactly one effective latest decision per gate. Concurrent decisions must be serialized per video/gate so two active heads cannot exist. Enforce this in the write transaction and, where supported, a database uniqueness/constraint strategy; application convention alone is insufficient.

Moderation and copyright are independent gates. One `ALLOW` cannot satisfy the other gate. A later `HOLD` or `REMOVE` supersedes an earlier `ALLOW` and prevents new playback grants.

### 5.2 Reviewer authority — proposed

- The current `Role` enum has no moderator or copyright-reviewer role. Do not assume every `ADMIN` or `SUPERADMIN` automatically has both release capabilities.
- Introduce explicit capabilities such as `video.moderation.release` and `video.copyright.clearance`, assigned through a separately governed permission model or an explicitly approved role-to-capability mapping.
- At decision-write time, validate the actor's current account state, required capability, assignment/case scope and separation-of-duties rules. The uploader/video owner must not approve their own video; a copyright claimant must not approve their own claim.
- Persist the actor ID, capability/policy version and decision evidence with the immutable event. The resolver must verify the recorded authority contract and that the actor/decision has not been revoked or superseded. A trusted resolver computes the Phase 4.2 `reviewerAuthorized` flag; a client never supplies it.
- `AdminAuditLog` can complement the decision event for operational audit, but its generic JSON row alone is not the release source of truth. If append-only assurance is required, enforce restricted write-only access/DB constraints for the decision history.

## 6. Unlisted share-credential lifecycle — proposed

### 6.1 Record and secret
Use a separate `VideoShareCredential` record scoped to one `UNLISTED` video. A future schema should store at minimum:
- credential ID and `videoId`;
- unique `tokenHash` only (never plaintext secret);
- `createdByUserId`, `createdAt`, optional `expiresAt`, `revokedAt`;
- optional label for creator-side management and a `supersedesCredentialId`/rotation link.

Generate a 32-byte cryptographically random secret (256 bits). The existing token primitive already does this and computes SHA-256. Store only the hash; reveal the plaintext once to the owner when creating or rotating the share link. Never put the plaintext into logs, analytics, audit metadata, database columns, error messages or client local storage.

A credential is valid only when:
- its hash matches an exact well-formed submitted secret;
- it is bound to the requested video;
- the video is still `UNLISTED`;
- the credential is not revoked and has not expired;
- the video, channel, owner, asset and both release decisions independently pass the remaining playback policy.

### 6.2 Verification and delivery to the browser
- The browser submits the secret in a same-origin POST body or protected header to the server. Do not put it in a query string, route path, analytics event or Referer-bearing third-party URL.
- For a shareable link, a future UX may carry the secret in the URL fragment only (`#...`, which is not sent in the HTTP request). The first-party page must extract it, remove the fragment from browser history immediately, and POST it to the server before loading third-party scripts or analytics. The secret must not be copied into a query string.
- Server-side verification hashes the submitted value and performs an indexed lookup on `tokenHash`, bound to `videoId`, expiry and revocation state. Never trust a client-sent “credential valid” boolean.
- The secret is a reusable bearer credential until revoked/expired, not a one-time session token. A successful verification grants no persistent account entitlement; it only allows the current playback authorization decision to proceed.
- Apply rate limits to invalid attempts, avoid username/video existence disclosures, and retain no raw secret. With a 256-bit random secret and indexed hash lookup, an ordinary exact hash lookup is sufficient; if application code compares fixed-length hash buffers directly, use a constant-time comparison.
- Owner rotation/revocation must atomically revoke the prior credential(s) and create the replacement. Old links then fail on the next context resolution. Restrict create/rotate/revoke to the authenticated channel owner; do not let an admin role silently impersonate the owner.

### 6.3 Privacy and revocation
- Avoid per-viewer persistent tracking solely for share-link use. If abuse controls need telemetry, retain only minimal, time-bounded, rate-limiting data and do not store the plaintext.
- Changing visibility away from `UNLISTED`, video removal, owner/account enforcement or a release HOLD/REMOVE must deny new contexts even if a share credential row remains unexpired.
- A share credential cannot bypass video state, asset state, channel state, account state, moderation, copyright or grant-expiry checks.

## 7. Data consistency, caching and race conditions

- Resolve records from the active NexaFilm database only; never fall back to legacy OTT databases or demo fixtures.
- Use a short bounded database transaction/snapshot for the context read so video, asset, channel, owner, share-credential and release-decision facts are read consistently. Do not hold a database transaction open while making an external provider request.
- Do not cache authorization contexts or a positive release result across requests. Re-read current state for every grant request.
- Decision updates, claim opening, share revocation, visibility changes and asset replacement must take effect for all subsequent context reads.
- A future delivery adapter introduces a race between the database read and provider grant creation. Pin the grant to the same immutable asset/release/share versions; recheck revocation/version state before returning it; keep expiry short and document provider-side revocation/purge limitations.
- The current `VideoAsset` model has no explicit immutable rendition-version key. Before a real provider adapter, decide whether to add an immutable asset-version record or version identifier and bind the provider manifest to it. The existing `sourceSha256` alone identifies source bytes, not necessarily a particular transcoded HLS rendition set.

## 8. Future resolver interface — contract only

A future implementation may expose an internal service resembling:

```ts
type ResolvePlaybackContextInput = {
  videoId: string;
  viewerSession: { userId: string } | null; // server-resolved only
  unlistedShareSecret?: string;             // protected request input
};

type ResolvePlaybackContextResult =
  | { ok: true; context: PlaybackAuthorizationContext; internalVersionRefs: {
      moderationDecisionId: string;
      copyrightDecisionId: string;
      assetVersionId: string;
      shareCredentialId?: string;
    } }
  | { ok: false; code: "NOT_FOUND" | "UNAUTHORIZED" | "NOT_READY" | "RELEASE_BLOCKED" | "INVALID_SHARE_CREDENTIAL" | "CONTEXT_UNAVAILABLE" };
```

This signature is illustrative, not implemented. `viewerSession` must be created by a server wrapper around `getApiSession()`, and the unlisted secret must be consumed only by the server-side verifier. Internal version references are not client-visible and allow a future grant coordinator to detect changes during issuance.

## 9. Required tests before resolver implementation can pass

- Anonymous versus valid authenticated session versus revoked/invalid session; invalid session is never silently treated as anonymous.
- Owner, unrelated viewer and banned/unverified viewer.
- Video not found; mismatched channel/owner; inactive channel.
- READY asset bound to the current video and accepted source/rendition version; missing, replaced, stale or non-READY asset.
- Missing moderation decision; HOLD/REMOVE; superseded/revoked decision; wrong video; unauthorized reviewer; self-approval; reviewer account disabled; concurrent decisions with one effective head.
- Missing copyright clearance; open/needs-information/reviewing claim; resolved/dismissed claim without explicit ALLOW; later claim opening after earlier clearance; HOLD/REMOVE; unauthorized claimant/reviewer conflict.
- Unlisted credential valid, wrong video, malformed, expired, revoked, rotated, replayed before expiry, and secret supplied on PUBLIC/PRIVATE video.
- Credential hash at rest only; plaintext not in logs, audit metadata, responses, analytics or database.
- Share rotation race and simultaneous verification/revocation.
- Visibility change, owner ban, channel suspension, moderation hold, copyright hold and asset replacement deny the next context.
- Consistent read under concurrent change; no positive context cache; safe error mapping and non-enumerating private denial.
- The resulting context passes to the Phase 4.2 policy service only; no provider call occurs when resolver or policy denies.

## 10. Acceptance and next boundary

**Phase 4.3 design acceptance:**
- all current repository facts and missing model/permission sources are explicitly identified;
- the resolver's trusted inputs and server-only outputs are defined;
- moderation and copyright clearance are independent, typed, versioned, auditable release gates;
- reviewer authority is explicit and not inferred from the existing ADMIN/SUPERADMIN roles;
- unlisted secrets use hash-only storage, binding, expiry, rotation, revocation and protected transport;
- current asset/rendition version and read-consistency/race requirements are explicit;
- a resolver-specific test matrix exists;
- no code, schema, route, secret, provider, token, database or media delivery change is included.

**Historical design boundary:** this document records the Phase 4.3 design-only state. Phase 4.4 later implemented release/share persistence, and Phase 4.5 implemented the trusted context resolver, reviewer-authority checks and share-secret verification. Current implementation/evidence is in `docs/PHASE_4_PLAYBACK_CONTEXT_RESOLVER_IMPLEMENTATION.md` and the canonical `docs/ROADMAP.md`.

**Still NO-GO:** no playback route or media provider is configured, no derived-rendition version binding exists, and no media is served. The resolver is a server-side context service only.

## 11. Repository sources reviewed

- `docs/ROADMAP.md`
- `docs/PHASE_4_PLAYBACK_AUTHORIZATION_DESIGN.md`
- `docs/PHASE_4_PLAYBACK_AUTHORIZATION_IMPLEMENTATION.md`
- `prisma/schema.prisma` — `User`, `Role`, `Channel`, `Video`, `VideoAsset`, `ModerationCase`, `CopyrightClaim`, `AdminAuditLog` and `UploadIntent`
- `lib/security/api-session.ts`
- `lib/auth-options.ts`
- `lib/security/tokens.ts`
- `lib/security/admin-audit-log.ts`
- `lib/playback/playback-authorization.ts`
- `app/api` route tree
