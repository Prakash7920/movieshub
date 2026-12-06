import {
  PLAYBACK_GRANT_TTL_SECONDS,
  PLAYBACK_RESOURCE_SCOPES,
  type IssuedPlaybackGrant,
  type PlaybackDeliveryAdapter,
  type PlaybackVersionBinding,
} from "./playback-delivery-adapter";

export type PlaybackVisibility = "PUBLIC" | "UNLISTED" | "PRIVATE";
export type PlaybackVideoStatus = "DRAFT" | "PROCESSING" | "READY" | "FAILED" | "BLOCKED" | "REMOVED";
export type PlaybackAssetStatus = "QUARANTINED" | "SCANNING" | "TRANSCODING" | "READY" | "FAILED" | "REMOVED";
export type PlaybackChannelStatus = "ACTIVE" | "SUSPENDED" | "CLOSED";
export type PlaybackReleaseDecisionValue = "ALLOW" | "HOLD" | "REMOVE";

export type PlaybackReleaseDecision = Readonly<{
  decision: PlaybackReleaseDecisionValue;
  policyVersion: string;
  decidedByUserId: string;
  reviewerAuthorized: boolean;
  decidedAt: Date;
}>;

export type PlaybackAuthorizationContext = Readonly<{
  now: Date;
  video: null | Readonly<{
    id: string;
    ownerUserId: string;
    channelId: string;
    visibility: PlaybackVisibility;
    status: PlaybackVideoStatus;
    publishedAt: Date | null;
  }>;
  asset: null | Readonly<{
    id: string;
    videoId: string;
    status: PlaybackAssetStatus;
    sourceSha256: string;
  }>;
  channel: null | Readonly<{
    id: string;
    ownerUserId: string;
    status: PlaybackChannelStatus;
  }>;
  owner: null | Readonly<{
    id: string;
    isBanned: boolean;
    isEmailVerified: boolean;
  }>;
  viewer: null | Readonly<{
    id: string;
    sessionValid: boolean;
    isBanned: boolean;
    isEmailVerified: boolean;
  }>;
  /**
   * True only after a separate server-side unlisted-secret verifier succeeds.
   * The video ID is never an unlisted authorization credential.
   */
  unlistedShareCredentialValid?: boolean;
  moderationRelease: PlaybackReleaseDecision | null;
  copyrightRelease: PlaybackReleaseDecision | null;
}>;

export type PlaybackDenialCode =
  | "VIDEO_NOT_FOUND"
  | "VIDEO_NOT_READY"
  | "VIDEO_NOT_PUBLISHED"
  | "VIDEO_VISIBILITY_INVALID"
  | "ASSET_NOT_READY"
  | "ASSET_REFERENCE_INVALID"
  | "CHANNEL_NOT_ACTIVE"
  | "OWNER_NOT_ELIGIBLE"
  | "VIEWER_NOT_ELIGIBLE"
  | "MODERATION_NOT_RELEASED"
  | "COPYRIGHT_NOT_RELEASED"
  | "PRIVATE_OWNER_ONLY"
  | "UNLISTED_CREDENTIAL_REQUIRED"
  | "INVALID_AUTHORIZATION_CONTEXT"
  | "VERSION_BINDING_INVALID"
  | "DELIVERY_UNAVAILABLE";

export type PlaybackAuthorizationDecision =
  | Readonly<{ allowed: true; videoId: string; assetId: string; assetSha256: string }>
  | Readonly<{ allowed: false; code: PlaybackDenialCode }>;

function isValidDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function hasRelease(decision: PlaybackReleaseDecision | null, now: Date): boolean {
  return Boolean(
    decision &&
    decision.decision === "ALLOW" &&
    typeof decision.policyVersion === "string" &&
    decision.policyVersion.trim().length > 0 &&
    typeof decision.decidedByUserId === "string" &&
    decision.decidedByUserId.trim().length > 0 &&
    decision.reviewerAuthorized === true &&
    isValidDate(decision.decidedAt) &&
    decision.decidedAt.getTime() <= now.getTime(),
  );
}

/**
 * Pure policy evaluation. Callers must provide current server-resolved records;
 * this function intentionally has no database, provider or network dependency.
 */
export function evaluatePlaybackAuthorization(
  context: PlaybackAuthorizationContext,
): PlaybackAuthorizationDecision {
  if (!isValidDate(context.now)) {
    return { allowed: false, code: "INVALID_AUTHORIZATION_CONTEXT" };
  }

  const { now, video, asset, channel, owner, viewer } = context;
  if (!video || !video.id || !video.ownerUserId || !video.channelId) {
    return { allowed: false, code: "VIDEO_NOT_FOUND" };
  }

  if (video.status !== "READY") {
    return { allowed: false, code: "VIDEO_NOT_READY" };
  }
  if (video.visibility !== "PUBLIC" && video.visibility !== "UNLISTED" && video.visibility !== "PRIVATE") {
    return { allowed: false, code: "VIDEO_VISIBILITY_INVALID" };
  }

  if (!asset || asset.status !== "READY") {
    return { allowed: false, code: "ASSET_NOT_READY" };
  }
  if (
    !asset.id ||
    asset.videoId !== video.id ||
    !/^[a-f0-9]{64}$/i.test(asset.sourceSha256)
  ) {
    return { allowed: false, code: "ASSET_REFERENCE_INVALID" };
  }

  if (
    !channel ||
    channel.id !== video.channelId ||
    channel.ownerUserId !== video.ownerUserId ||
    channel.status !== "ACTIVE"
  ) {
    return { allowed: false, code: "CHANNEL_NOT_ACTIVE" };
  }

  if (
    !owner ||
    owner.id !== video.ownerUserId ||
    owner.isBanned ||
    !owner.isEmailVerified
  ) {
    return { allowed: false, code: "OWNER_NOT_ELIGIBLE" };
  }

  if (
    viewer &&
    (!viewer.id || !viewer.sessionValid || viewer.isBanned || !viewer.isEmailVerified)
  ) {
    return { allowed: false, code: "VIEWER_NOT_ELIGIBLE" };
  }

  if (!hasRelease(context.moderationRelease, now)) {
    return { allowed: false, code: "MODERATION_NOT_RELEASED" };
  }
  if (!hasRelease(context.copyrightRelease, now)) {
    return { allowed: false, code: "COPYRIGHT_NOT_RELEASED" };
  }

  const isOwner = viewer?.id === video.ownerUserId;
  if (video.visibility === "PUBLIC" || video.visibility === "UNLISTED") {
    if (
      !video.publishedAt ||
      !isValidDate(video.publishedAt) ||
      video.publishedAt.getTime() > now.getTime()
    ) {
      return { allowed: false, code: "VIDEO_NOT_PUBLISHED" };
    }
  }

  if (video.visibility === "PRIVATE" && !isOwner) {
    return { allowed: false, code: "PRIVATE_OWNER_ONLY" };
  }

  if (
    video.visibility === "UNLISTED" &&
    !isOwner &&
    context.unlistedShareCredentialValid !== true
  ) {
    return { allowed: false, code: "UNLISTED_CREDENTIAL_REQUIRED" };
  }

  return {
    allowed: true,
    videoId: video.id,
    assetId: asset.id,
    assetSha256: asset.sourceSha256.toLowerCase(),
  };
}

export type PlaybackAuthorizationResult =
  | Readonly<{
      ok: true;
      videoId: string;
      assetId: string;
      grant: IssuedPlaybackGrant;
    }>
  | Readonly<{ ok: false; code: PlaybackDenialCode }>;

/**
 * Runs the pure policy first and invokes only the injected delivery adapter.
 * Production routes/providers are deliberately not wired by this checkpoint.
 */
function isNonEmptyBoundedText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

/** Validate the complete immutable lineage before any delivery adapter is invoked. */
export function isValidPlaybackVersionBinding(
  value: unknown,
  expectedSourceSha256: string,
): value is PlaybackVersionBinding {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  const source = candidate.sourceVersion;
  const renditions = candidate.renditions;
  if (!source || typeof source !== "object" || !Array.isArray(renditions) || renditions.length < 1 || renditions.length > 16) {
    return false;
  }

  const sourceRecord = source as Record<string, unknown>;
  if (
    !isNonEmptyBoundedText(sourceRecord.id, 128) ||
    !isNonEmptyBoundedText(sourceRecord.storageObjectKey, 512) ||
    !isNonEmptyBoundedText(sourceRecord.storageObjectVersion, 512) ||
    typeof sourceRecord.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(sourceRecord.sha256) ||
    sourceRecord.sha256 !== expectedSourceSha256
  ) {
    return false;
  }

  const seenIds = new Set<string>();
  const seenProfiles = new Set<string>();
  for (const item of renditions) {
    if (!item || typeof item !== "object") return false;
    const rendition = item as Record<string, unknown>;
    if (
      !isNonEmptyBoundedText(rendition.id, 128) ||
      seenIds.has(rendition.id) ||
      rendition.sourceVersionId !== sourceRecord.id ||
      !isNonEmptyBoundedText(rendition.profileKey, 64) ||
      !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(rendition.profileKey) ||
      seenProfiles.has(rendition.profileKey) ||
      typeof rendition.revision !== "number" ||
      !Number.isSafeInteger(rendition.revision) ||
      (rendition.revision as number) < 1 ||
      !isNonEmptyBoundedText(rendition.storageObjectKey, 512) ||
      !isNonEmptyBoundedText(rendition.storageObjectVersion, 512) ||
      typeof rendition.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(rendition.sha256) ||
      typeof rendition.fileSizeBytes !== "string" ||
      !/^[1-9][0-9]{0,19}$/.test(rendition.fileSizeBytes) ||
      !isNonEmptyBoundedText(rendition.mimeType, 127)
    ) {
      return false;
    }
    seenIds.add(rendition.id);
    seenProfiles.add(rendition.profileKey);
  }
  return true;
}

export async function authorizePlayback(
  context: PlaybackAuthorizationContext,
  delivery: PlaybackDeliveryAdapter,
  versionBinding: PlaybackVersionBinding | null | undefined,
): Promise<PlaybackAuthorizationResult> {
  const decision = evaluatePlaybackAuthorization(context);
  if (!decision.allowed) return { ok: false, code: decision.code };
  if (!isValidPlaybackVersionBinding(versionBinding, decision.assetSha256)) {
    return { ok: false, code: "VERSION_BINDING_INVALID" };
  }

  const expiresAt = new Date(context.now.getTime() + PLAYBACK_GRANT_TTL_SECONDS * 1000);
  try {
    const grant = await delivery.issuePlaybackGrant({
      videoId: decision.videoId,
      assetId: decision.assetId,
      assetSha256: decision.assetSha256,
      sourceVersion: versionBinding.sourceVersion,
      renditions: versionBinding.renditions,
      audience: "nexafilm-hls-playback",
      scopes: PLAYBACK_RESOURCE_SCOPES,
      expiresAt,
    });

    if (
      !/^[A-Za-z0-9._:-]{1,128}$/.test(grant.opaqueGrantReference) ||
      grant.adapterKind !== "fake" ||
      !(grant.expiresAt instanceof Date) ||
      !Number.isFinite(grant.expiresAt.getTime()) ||
      grant.expiresAt.getTime() <= context.now.getTime() ||
      grant.expiresAt.getTime() > expiresAt.getTime()
    ) {
      return { ok: false, code: "DELIVERY_UNAVAILABLE" };
    }

    return {
      ok: true,
      videoId: decision.videoId,
      assetId: decision.assetId,
      grant,
    };
  } catch {
    return { ok: false, code: "DELIVERY_UNAVAILABLE" };
  }
}
