# NexaFilm Phase 4.1 — Secure Playback Authorization Design

**Prepared:** 2026-12-06 (Asia/Kolkata)  
**Checkpoint:** Phase 4.1 — provider-neutral playback access-control design  
**Status:** DESIGN PASS — implementation NOT STARTED  
**Source branch:** `rebuild/youtube-style-video-platform`  
**Scope:** Documentation and policy design only

## 1. Purpose and boundary

Define how NexaFilm will authorize playback for PUBLIC, UNLISTED and PRIVATE videos before selecting a media delivery provider or implementing a player.

The design follows the Product Vision requirement: playback authorization is short-lived and the grant decision rechecks video status, visibility, channel state, account state and moderation decisions every time a grant is issued.

This checkpoint does **not**:
- add a playback API, player, HLS manifest, segment route, CDN or provider SDK;
- select Cloudflare Stream, Mux, S3, R2 or another media vendor;
- create a share token, playback-grant table, Prisma model or migration;
- issue a signed URL, cookie, playback token or upload capability;
- transfer, store, transcode or serve media bytes;
- change credentials, environments, Preview, Production or any database.

## 2. Existing implementation facts reviewed

The following are observations from the current branch, not proposed behavior:

- Prisma defines `VideoVisibility` as `PRIVATE`, `UNLISTED` and `PUBLIC`.
- `VideoStatus` includes `DRAFT`, `PROCESSING`, `READY`, `FAILED`, `BLOCKED` and `REMOVED`.
- `AssetStatus` includes `QUARANTINED`, `SCANNING`, `TRANSCODING`, `READY`, `FAILED` and `REMOVED`.
- `Video` contains visibility, status, channel, `publishedAt`, `commentsEnabled` and metadata.
- `VideoAsset` contains internal `storageObjectKey`, `providerAssetRef` and `playbackManifestRef`, plus SHA-256, byte size, media metadata and asset status. These provider/storage references must remain server-side.
- `Channel` has `ACTIVE`, `SUSPENDED` and `CLOSED` states. `User` has `isBanned` and `isEmailVerified`.
- Moderation cases have `OPEN`, `REVIEWING`, `ACTIONED` and `DISMISSED` states. Copyright claims have `OPEN`, `NEEDS_INFORMATION`, `REVIEWING`, `RESOLVED` and `DISMISSED` states.
- There is no `PlaybackGrant`, unlisted share-token, private viewer ACL or machine-readable playback release-decision model in the current Prisma schema.
- `app/videos/[videoId]/page.tsx` resolves a sample video from `lib/demo-discovery.ts`; it does not load a database video or authorize media access. `components/home/video-detail.tsx` renders an explicit “playback unavailable” sample placeholder.
- The existing API session helper obtains the NextAuth session user ID. The auth callbacks check session revocation and the current user's banned, verified and password-change state. Existing creator mutations independently recheck user and channel ownership/state.
- The architecture document says media storage and processing/delivery provider are not selected.

Therefore, current sample detail pages are not evidence of a playback implementation. No playback-grant endpoint or live media path exists in the inspected route tree.

## 3. Authorization policy

### 3.1 Shared mandatory gates

Every playback-grant request must load authoritative records server-side. Never accept a client-provided owner ID, channel ID, video state, asset state, visibility, provider key, object key or manifest reference as authorization evidence.

A grant is denied unless all applicable conditions below are true:

1. The video exists and is not `DRAFT`, `PROCESSING`, `FAILED`, `BLOCKED` or `REMOVED`.
2. A linked `VideoAsset` exists and its state is exactly `READY`.
3. The channel is `ACTIVE`.
4. The video owner's account exists and is not banned. The account must remain eligible under account enforcement and verification policy.
5. Current moderation and copyright policy explicitly allows playback. An unresolved hold, active restriction, removal, takedown or missing release decision fails closed.
6. The asset reference is the current immutable accepted asset/version for this video. A replaced or superseded asset cannot inherit an old grant.
7. The requested visibility and viewer identity satisfy the matrix below.
8. The grant is limited to this one video and its approved playback renditions, and has a short expiry.

Public playback may be anonymous. A signed-in viewer who is banned must not receive a playback grant. Creator ownership is always established from the authenticated session and database relation—not request fields.

### 3.2 Visibility matrix

| Video visibility | Who may receive a grant | Publication requirement | Discovery behavior |
|---|---|---|---|
| `PUBLIC` | Anonymous or eligible signed-in viewer | `VideoStatus.READY`, `AssetStatus.READY`, `publishedAt` set, active channel/owner and moderation release | May appear in approved public discovery |
| `UNLISTED` | Viewer presenting the valid unlisted share credential, or the owner | Same ready/release requirements as public | Excluded from search, home feed, recommendations and public channel listings |
| `PRIVATE` | Owner only by default; an explicitly authorized viewer only after a separate ACL design exists | Owner preview requires ready video and asset; public publication is not implied | Excluded from all public discovery |

**Unlisted-link security decision:** the ordinary `videoId` is a record locator, not an authorization credential. The implementation must not rely on identifier obscurity alone. Add a dedicated cryptographically random share secret (target: at least 192 bits of entropy), store only its hash, scope it to one video, compare it safely, and support rotation/revocation. The share secret is used to request a grant; it is not a permanent media URL or provider credential. The plaintext share secret must not be logged or stored in localStorage.

**Private sharing:** the current schema has no viewer ACL. Until an ACL model, invitation lifecycle, revocation and audit policy are separately designed, private playback is owner-only. Do not treat an admin role as an implicit private-video viewer grant.

**Administrative access:** moderators/operators must use a separate audited break-glass workflow with an explicit case/reason and least privilege. Do not reuse the public playback-grant path or silently bypass creator privacy.

### 3.3 Moderation and copyright dependency

The current moderation/copyright models do not express a sufficiently precise, machine-readable playback decision. A free-text `decisionReason` or a terminal status such as `ACTIONED` is not enough to infer that playback is allowed.

Before a grant can be enabled, the policy layer must obtain an explicit release decision from the Trust & Safety workflow (for example, ALLOW, HOLD or REMOVE with policy version, decision actor and timestamp). Until that contract exists, any unresolved or ambiguous moderation/copyright state must fail closed. Phase 5 policy design remains a dependency for enabling public or unlisted playback.

## 4. Proposed grant and delivery contract

This is a provider-neutral contract for a future implementation, not a chosen vendor or API.

1. The client requests playback for a single video through a same-origin application endpoint. For an unlisted video, it supplies the share secret only in the protected request body/header flow; never in a query string.
2. The server authenticates an optional viewer session and loads the video, owner, channel, current asset, current asset version and moderation/copyright release decision.
3. The server evaluates the visibility matrix and shared mandatory gates. It returns a non-enumerating denial for unauthorized PRIVATE resources and does not disclose whether a private video exists.
4. A provider adapter creates a narrowly scoped, short-lived delivery authorization for only the approved HLS manifest/renditions belonging to that immutable asset version.
5. The application returns only a playback manifest entry point and the minimal player configuration. It never returns source storage keys, raw source URLs, provider asset identifiers, internal manifest references, storage credentials or broad provider tokens.
6. Every master/variant playlist, segment, subtitle and protected playback resource must be covered by the same authorization boundary. A public manifest with private segments (or the reverse) is not acceptable.
7. Delivery authorization must be checked before a cache hit can disclose private media. Cache keys and cache policy must not allow one viewer's authorization to leak to another. Unauthorized/expired responses are not cached as successful content.
8. The grant must be audience-bound to the playback delivery service, scoped to the exact video/asset version and playback operations, and time-limited. Target maximum lifetime: **5 minutes**, subject to provider capability review; use a shorter lifetime when available.
9. On visibility changes, account/channel enforcement, moderation hold, asset replacement or removal, new grants are denied immediately. The chosen provider must support short grant expiry and a documented revocation/purge strategy. Do not claim instantaneous mid-stream revocation unless the provider proves it.
10. The grant response and all player errors must be safe to log. Never log the share secret, signed token, cookie, storage key or private manifest/segment URL.

### Provider-selection gates

No provider is selected here. Before implementation, compare candidates for:
- private HLS delivery with signed-token or signed-cookie authorization;
- enforcement on every playlist, segment, subtitle and rendition request;
- token audience/scope binding and expiry granularity;
- revocation, asset disable and CDN purge behavior;
- cache authorization ordering and cross-viewer isolation;
- secure origin isolation so source objects cannot be fetched directly;
- webhook authenticity and asset-version identity;
- deletion, privacy, region controls and auditable provider-side state;
- costs at realistic watch-time and egress volumes, without enabling an additional subscription during design.

Reject any provider path that requires a public source bucket, exposes a permanent source-media URL, or cannot reliably protect every HLS child resource.

## 5. Security and privacy requirements

- **No direct source-media URLs:** browser-visible responses contain only the approved playback entry point; raw source/object paths are never exposed.
- **Grant minimization:** one video, one immutable asset version, playback-only scope, short expiry and no list/read/delete/source privileges.
- **Session hygiene:** signed-in identity is validated using the existing session-revocation/account-state path. Never trust a user ID supplied in JSON.
- **Unlisted credential hygiene:** high-entropy, hash-at-rest, constant-time comparison where applicable, no query-string transport, rate-limited checks, rotation and revocation.
- **Fail closed:** missing asset, missing policy result, ambiguous moderation state, unknown provider response, token validation failure or stale asset version denies playback.
- **Enumeration resistance:** private denial responses do not reveal whether a video, asset, owner or channel exists.
- **CSRF/origin protection:** grant issuance is same-origin and protected by the application's request-guard policy; CORS is not authorization.
- **Rate limiting:** apply per-account and per-network limits to grant and unlisted-secret verification requests.
- **Cache isolation:** private media and authorization responses cannot be served from an unpartitioned shared cache.
- **Auditability:** record grant issuance/denial category, video, asset version, actor class, policy version and timestamp without storing bearer secrets or unnecessary viewer data.
- **Privacy:** do not retain raw IPs or create persistent anonymous viewer profiles solely to authorize playback.

## 6. Required test matrix before implementation can pass

The implementation checkpoint must add isolated unit/integration tests for all of the following. This design document does not claim these tests have run.

### Positive paths
- Public + READY video + READY asset + published + active channel + explicit moderation release → grant allowed for anonymous viewer.
- Same public video → grant allowed for an eligible signed-in viewer.
- Unlisted video → allowed only with valid share credential; not returned by search/feed/channel discovery.
- Private video → allowed for owner session; denied to unrelated viewer.
- Owner preview of a READY private asset does not make the video public.

### Mandatory negative paths
- Unknown video ID, malformed ID and path traversal.
- Every non-READY video state; every non-READY asset state; missing asset.
- Unpublished public/unlisted video.
- Suspended/closed channel; missing or banned owner; ineligible viewer session; revoked session.
- Missing, wrong, expired, rotated or revoked unlisted share credential.
- Open/reviewing/ambiguous moderation or copyright decision; hold/remove/takedown.
- Stale/superseded asset version, changed visibility and revoked access.
- Token tampering, wrong audience, wrong video, wrong asset/version, missing scope and expired grant.
- Manifest, child playlist, segment, subtitle and other protected rendition requested without valid authorization.
- Direct source-object URL/key attempts and provider response/error leakage.
- Cross-viewer cache isolation; cache hit after authorization denial; expiry at the edge.
- Grant endpoint CSRF/origin failure, rate-limit exhaustion and malformed request body.
- Moderator access without case/reason; user-supplied role/owner/channel fields.

### Response and observability assertions
- No response, HTML, client state, error, analytics payload or application log contains `storageObjectKey`, raw source URL, `providerAssetRef`, `playbackManifestRef`, unlisted share secret or signed grant.
- Unauthorized private requests return a non-enumerating denial.
- A grant never authorizes a different video or asset version.
- Visibility/account/channel/moderation changes deny all subsequent new grants.
- Expired or tampered grants fail closed at both the manifest and every child resource.

## 7. Acceptance and explicit non-goals

**Phase 4.1 design acceptance:**
- current models/routes and existing safeguards are accurately inventoried;
- public, unlisted and private rules are explicit;
- unlisted authorization does not depend on `videoId` secrecy;
- moderation/copyright release is identified as an implementation dependency;
- the grant is short-lived, version-bound, least-privilege and provider-neutral;
- HLS child resources, source URL secrecy, cache isolation, revocation and privacy are covered;
- the negative/positive test matrix is documented;
- no implementation or infrastructure change is included.

**Not proven by this checkpoint:** provider behavior, actual media access, signed-token enforcement, CDN cache correctness, midstream revocation, HLS player compatibility, media storage, transcode, playback performance or Production readiness.

**Next single task after this design checkpoint:** implement a provider-independent playback authorization policy service with a fake delivery adapter and isolated denial-matrix tests. Do not issue provider tokens or serve media bytes in that task. A real provider adapter and browser/HLS proof require a later, separately approved checkpoint.

## 8. Source files reviewed

- `docs/PRODUCT_VISION.md`
- `docs/ARCHITECTURE.md`
- `docs/ROADMAP.md`
- `prisma/schema.prisma`
- `app/videos/[videoId]/page.tsx`
- `components/home/video-detail.tsx`
- `lib/demo-discovery.ts`
- `lib/auth-options.ts`
- `lib/security/api-session.ts`
- `app/api/studio/videos/route.ts`
- `app/api/studio/uploads/route.ts`
- `docs/UPLOAD_INTENT_SECURITY_DESIGN.md`
