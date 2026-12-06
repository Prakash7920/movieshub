export const PLAYBACK_GRANT_TTL_SECONDS = 5 * 60;

export const PLAYBACK_RESOURCE_SCOPES = [
  "manifest",
  "variant-playlist",
  "segment",
  "subtitle",
] as const;

export type PlaybackResourceScope = (typeof PLAYBACK_RESOURCE_SCOPES)[number];

export type PlaybackGrantRequest = Readonly<{
  videoId: string;
  assetId: string;
  assetSha256: string;
  audience: "nexafilm-hls-playback";
  scopes: readonly PlaybackResourceScope[];
  expiresAt: Date;
}>;

export type IssuedPlaybackGrant = Readonly<{
  /** Opaque server-side reference. This is not a URL, cookie or bearer token. */
  opaqueGrantReference: string;
  expiresAt: Date;
  adapterKind: "fake" | "provider";
}>;

export interface PlaybackDeliveryAdapter {
  issuePlaybackGrant(request: PlaybackGrantRequest): Promise<IssuedPlaybackGrant>;
}
