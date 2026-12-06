export const PLAYBACK_GRANT_TTL_SECONDS = 5 * 60;

export const PLAYBACK_RESOURCE_SCOPES = [
  "manifest",
  "variant-playlist",
  "segment",
  "subtitle",
] as const;

export type PlaybackResourceScope = (typeof PLAYBACK_RESOURCE_SCOPES)[number];

export type PlaybackSourceVersionBinding = Readonly<{
  id: string;
  storageObjectKey: string;
  storageObjectVersion: string;
  sha256: string;
}>;

export type PlaybackRenditionVersionBinding = Readonly<{
  id: string;
  sourceVersionId: string;
  profileKey: string;
  revision: number;
  storageObjectKey: string;
  storageObjectVersion: string;
  sha256: string;
  /** Canonical base-10 string so the binding remains JSON-safe. */
  fileSizeBytes: string;
  mimeType: string;
}>;

export type PlaybackVersionBinding = Readonly<{
  sourceVersion: PlaybackSourceVersionBinding;
  /** Only the newest immutable revision for each profile may be supplied. */
  renditions: readonly PlaybackRenditionVersionBinding[];
}>;

export type PlaybackGrantRequest = Readonly<{
  videoId: string;
  assetId: string;
  assetSha256: string;
  sourceVersion: PlaybackSourceVersionBinding;
  renditions: readonly PlaybackRenditionVersionBinding[];
  audience: "nexafilm-hls-playback";
  scopes: readonly PlaybackResourceScope[];
  expiresAt: Date;
}>;

export type IssuedPlaybackGrant = Readonly<{
  /** Opaque server-side reference. This is not a URL, cookie or bearer token. */
  opaqueGrantReference: string;
  expiresAt: Date;
  adapterKind: "fake";
}>;

export interface PlaybackDeliveryAdapter {
  issuePlaybackGrant(request: PlaybackGrantRequest): Promise<IssuedPlaybackGrant>;
}
