# Phase 4.9.5 — Mux Preview Integration Contract

**Status:** Contract drafted; implementation and vendor activation are not approved by this document  
**Date:** 2026-12-07  
**Scope:** Preview-only provider integration design  
**Decision inherited from Phase 4.9.4:** Mux Video is the preferred VOD delivery/transcoding provider  
**Change boundary:** Documentation only. No Mux environment, account, credentials, webhook, media asset, database, deployment, or Production resource is created or modified.

## 1. Objectives and non-goals

Define a provider-neutral application contract for using Mux in a Preview environment while preserving NexaFilm's rights-evidence workflow and Phase 4.8 immutable source-to-rendition lineage.

This checkpoint does not implement application routes, Prisma migrations, UI, SDK dependencies, vendor credentials, media uploads, playback, a paid plan, or Production configuration. It does not authorize uploading any real film.

## 2. Architecture decision

Mux is the delivery/transcoding provider, not the source-of-truth for NexaFilm's original media or rights records.

The application remains authoritative for:
- the work and immutable source-version identity;
- source SHA-256, byte length, media type, and immutable object version;
- rights evidence, reviewer decision, territory, permitted use, and validity window;
- upload-intent authorization and audit history;
- the mapping from one exact source version to its Mux asset and playback ID;
- publication, subscription, and playback-entitlement decisions.

Mux is authoritative only for its own ingest, processing, asset, playback-ID, and delivery state. Provider metadata must never replace or rewrite NexaFilm's source-version or rights records.

### 2.1 Source integrity is a hard gate

A Mux Direct Upload URL is a bearer capability. The passthrough field is useful for correlation, but it is not proof that the uploaded bytes equal the approved source version. A browser-supplied checksum is also not independent proof.

Therefore, the initial rights-managed path is:

1. An authorized uploader creates or resumes an application UploadIntent.
2. The source bytes land in NexaFilm-controlled immutable/versioned staging storage.
3. A trusted server-side process computes and records SHA-256, byte length, media type, and the exact immutable storage version.
4. A human reviewer approves the exact work/version and its rights scope.
5. The backend asks Mux to ingest that exact immutable source object using a short-lived, read-only source URL.
6. The backend records the resulting Mux asset as a rendition of that exact sourceVersionId; the link is immutable.

**Mux Direct Uploads are not the canonical rights-managed ingest path in this checkpoint.** They may be used for synthetic fixtures or a later separately approved flow only after a design demonstrates independent byte-level verification before a Mux asset can be bound to a source version. Do not bind based only on a client callback, matching file name, byte size, passthrough, or claimed client hash.

If the application cannot provide immutable source storage and trusted checksum verification, stop before Mux asset creation and mark the integration blocked. Do not weaken the Phase 4.8 invariant to make the provider flow work.

## 3. Provider-neutral application contract

Keep Mux-specific types and SDK calls inside a server-only adapter. Suggested conceptual interface:

- createRenditionFromVerifiedSource(input): accepts a verified immutable source locator/version, approved UploadIntent ID, opaque correlation ID, exact Preview origin, and required signed playback policy; returns provider asset and ingest identifiers.
- getRenditionStatus(providerAssetId): retrieves current provider state server-to-server.
- verifyWebhook(rawBody, headers): validates the provider signature against the environment-specific secret before parsing/trusting the event.
- createPlaybackGrant(input): produces a time-bounded playback token only after the application entitlement service approves the request.
- cancelIngest(providerUploadId) and revokeOrDeleteRendition(providerAssetId): controlled operational actions, separately authorized and audited.

Application services must not import the Mux SDK directly. The adapter must not decide rights, subscriptions, territories, reviewer approval, or publication status.

## 4. Upload-intent and rights authorization

Before any Mux ingest request, the server must load the UploadIntent and re-check all of the following at the time of action:

- authenticated actor and server-enforced role/permission;
- exact work ID and immutable sourceVersionId;
- trusted server-computed SHA-256, byte length, media type, and immutable source-object version;
- rights evidence is present and attached to this exact work/version;
- explicit human approval, reviewer identity, review timestamp, and auditable decision;
- permitted use includes the intended VOD/streaming operation;
- territory/country scope is defined and includes the intended Preview test location;
- licence start and expiry are valid now, with no revocation or hold;
- requested rendition profile is within the approved rights and operational policy;
- intent is in an allowed state and is not already bound to another provider asset.

Unknown, missing, expired, rejected, revoked, or conflicting evidence fails closed. A client-side flag is never an approval. The reviewer must approve the exact version; changing the source creates a new version and requires a fresh rights decision.

Persist an audit event for approval checks and provider operations without recording credentials, signed source URLs, direct-upload URLs, or playback JWTs.

## 5. Mux asset creation requirements

For the initial Preview design:

- Use a dedicated Mux Development/Preview environment with separate access credentials, signing keys, and webhook signing secret. Mux resources, access tokens, signing keys, and webhooks are environment-scoped.
- Use server-to-server Mux API calls only. Keep the Mux token ID, token secret, signing key ID, signing private key, and webhook secret in Preview-only secret storage. Never use a NEXT_PUBLIC variable or expose them to browser code.
- Generate a short-lived, read-only source URL for the exact immutable source object. Its expiry must be long enough for Mux to retrieve the source; never log or persist the raw URL in ordinary application records.
- Set the asset playback policy to signed; do not create public playback IDs for restricted NexaFilm content.
- Pass only an opaque, non-PII correlation identifier (for example, the UploadIntent ID or a random correlation ID) as provider passthrough metadata. Treat it as a lookup hint, not authorization.
- Set an explicit Preview origin and least-privilege asset settings. Do not use wildcard browser CORS origins.
- Start with the basic/lowest required video-quality profile for cost control. Any higher-resolution, DRM, or additional output requirement needs a separate cost and rights review.
- Store provider asset ID, provider environment, provider upload/ingest ID when available, playback ID, current provider state, and timestamps. Never store provider credentials or signed playback tokens alongside these records.

The Mux Direct Upload API supports an upload timeout from 60 to 604,800 seconds (default 3,600), a browser CORS origin, asset settings, and a test flag. If a later approved design uses it, choose the shortest timeout that safely covers the expected upload and bind the result only after independent source-byte verification. Do not return a Mux upload URL until the application authorization gate has passed.

## 6. Webhook verification and processing

Accept events only at a server-side Preview webhook endpoint.

1. Read and retain the exact raw request body before JSON parsing.
2. Verify the Mux-Signature header using the official Mux SDK verifier or an equivalent HMAC-SHA256 implementation over timestamp + "." + rawBody.
3. Enforce the timestamp tolerance (Mux SDK guidance defaults to five minutes) and use constant-time signature comparison.
4. Use the signing secret belonging to the exact Mux environment and webhook endpoint. Never reuse a Production secret in Preview.
5. Reject invalid signatures and stale timestamps; do not enqueue or mutate provider state for them.
6. Store each verified provider event ID under a unique constraint. Duplicate events must be idempotent.
7. Acknowledge valid events quickly with a 2xx response and process them asynchronously. Mux retries failed deliveries for up to 24 hours and duplicate deliveries can occur.
8. Correlate the event to the stored provider upload/asset IDs and UploadIntent. Fetch authoritative asset details from Mux server-to-server where needed; do not trust the browser or event passthrough field by itself.
9. Process only known event types. At minimum, support upload-to-asset association, video.asset.ready, and terminal upload/asset error states. Unknown events are recorded safely and ignored.
10. Apply monotonic state transitions. An out-of-order or duplicate event must not move a ready asset backwards or attach an asset to a different source version.

A Mux asset is not considered usable merely because an upload completed or an asset-created event arrived. It becomes a candidate rendition only after the expected Mux asset is independently retrieved and verified and its processing-ready event is accepted.

## 7. Immutable source-to-rendition binding

The persisted relationship must include at least:

- NexaFilm work ID;
- immutable source-version ID;
- trusted source SHA-256 and byte length;
- immutable source-object version/locator identifier (not a bearer URL);
- Mux environment identifier;
- Mux asset ID and signed playback ID;
- rendition/profile identifier and provider processing status;
- UploadIntent ID and rights-review decision reference;
- created/verified timestamps.

Enforce uniqueness so one provider asset cannot be bound to multiple source versions and a source-version-to-rendition association cannot be silently overwritten. Corrections or re-ingest create a new auditable rendition attempt; they never rewrite the historical source-version binding.

A rights expiry, revocation, territory change, or takedown must block new playback grants immediately. Provider deletion/revocation is a separate compensating operation and must be audited; do not rely on deletion alone as the entitlement check.

## 8. Playback-token contract

The browser requests playback through a NexaFilm server endpoint. Before issuing a token, the endpoint must verify:

- authenticated session and current account state;
- the requested title is published and not blocked/withdrawn;
- the rendition is ready and bound to the exact approved source version;
- rights evidence remains valid at the current time and covers the requested territory and VOD use;
- subscription/rental entitlement, if applicable, is current;
- no moderation, security, or takedown hold is active.

If any check fails or cannot be completed, do not issue a token.

For signed Mux playback:
- use a signed playback ID and sign the JWT on the server with the Preview signing key;
- include the playback ID as sub, video audience aud = "v", expiry exp, and the Mux signing key ID kid;
- include the configured playback-restriction ID when referrer/user-agent restrictions have been configured and approved;
- put no names, email addresses, account IDs, or other PII in JWT claims; a random non-identifying session correlation value is optional;
- never put the signing key or a reusable token-generation capability in client code;
- return only the minimum playback data needed by the player and never write the JWT to logs, analytics, error messages, or database records.

**Expiry nuance:** Mux states that the signed-token expiry must exceed the current time plus the video duration, or playback can stop before the asset finishes. Therefore the token must not be given an arbitrary short lifetime that is shorter than the asset duration. Use asset duration plus a small configured grace period; issue a fresh token when the viewer starts a new playback session or returns after expiry. A token remains usable until its expiry, so the entitlement check at issuance is not instant revocation. Emergency takedown requires a separate provider-side revoke/delete action and operational runbook.

Signed playback limits access through token validation; it does not prevent screen capture or guarantee DRM-grade copy protection. DRM is out of scope until separately costed and approved.

## 9. Cost and abuse controls for Preview

- Use only the dedicated Preview Mux environment and test assets during validation.
- Do not upload commercial or licensed film masters during this phase.
- Limit who can create intents, upload source objects, and trigger ingests; apply per-user and per-work concurrency limits.
- Configure maximum source size/duration and permitted file types as application policy before upload. Reject over-limit input before requesting provider processing.
- Expire and clean up abandoned staging objects and stale intents under an auditable retention policy.
- Track storage minutes, delivery minutes, processing failures, and estimated spend; configure provider/account alerts before any sustained test.
- Keep resolution and optional features at the minimum required level. No DRM or paid add-on is enabled by this design.
- Never automatically retry a failed ingest without an idempotency/duplicate-asset check.

## 10. Required acceptance tests before implementation can be marked PASS

All tests must run against mocks or an isolated Preview/test environment. No Production database or credentials.

1. Unauthenticated and unauthorized actors cannot create an UploadIntent or start ingest.
2. Pending, rejected, expired, revoked, territory-mismatched, or non-streaming rights evidence blocks ingest before any Mux API call.
3. A changed source hash, byte length, or immutable source-object version blocks ingest and cannot reuse a prior approval.
4. An approved, exact immutable source version creates one provider ingest attempt with signed playback policy and Preview-only settings.
5. Wildcard CORS, public playback policy, missing Preview secrets, or Production environment identifiers fail closed.
6. Invalid webhook signature and stale timestamp are rejected without state mutation.
7. A duplicate webhook event is processed once; valid events are acknowledged promptly.
8. A webhook for an unknown upload, a mismatched asset, or a different source version cannot create or overwrite a rendition binding.
9. The rendition remains unavailable until server-side asset verification and the accepted ready event complete.
10. Failed, errored, timed-out, cancelled, or unknown-state assets never receive playback tokens.
11. Playback token issuance fails for expired/revoked rights, unsupported territory, unpublished titles, missing entitlements, or non-ready/mismatched renditions.
12. JWT generation happens only server-side; tokens contain no PII, use the correct video audience and key ID, and expire no earlier than asset duration plus configured grace.
13. Provider credentials, source bearer URLs, upload URLs, and JWTs are absent from application logs and client bundles.
14. Re-ingest creates a new rendition attempt without changing the prior source-version binding.

## 11. Explicit blockers and next implementation boundary

Implementation remains BLOCKED until the Preview path has:
- an approved immutable source-staging/storage design that can independently verify bytes;
- an explicit maximum upload size, duration, and file-type policy;
- an approved Preview Mux environment and isolated credentials created by the account owner;
- Preview webhook URL and signing secret configured;
- a reviewed schema mapping to the existing Phase 4.8 lineage model;
- a small synthetic or otherwise explicitly rights-cleared test asset.

The next implementation checkpoint, after these prerequisites are independently verified, is to add the server-only provider adapter and isolated tests. It must not configure Mux Production, modify any Production environment variable, perform real content uploads, or enable public playback.

## 12. Official Mux references

- [Secure video playback](https://www.mux.com/docs/guides/secure-video-playback)
- [Direct uploads API](https://www.mux.com/docs/api-reference/video/direct-uploads)
- [Upload files directly](https://www.mux.com/docs/guides/upload-files-directly)
- [Verify webhook signatures](https://www.mux.com/docs/core/verify-webhook-signatures)
- [Listen for webhooks](https://www.mux.com/docs/core/listen-for-webhooks)
- [Mux environments and fundamentals](https://www.mux.com/docs/core/mux-fundamentals)
