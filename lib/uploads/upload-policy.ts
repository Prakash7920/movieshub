/**
 * Metadata-only creator upload policy. These are provisional Phase 3.2 beta
 * defaults, not a storage-provider guarantee or permission to issue upload URLs.
 * The daily byte budget is provisionally 3 × the 4 GiB per-intent ceiling.
 */
const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

export const UPLOAD_POLICY_V1 = Object.freeze({
  version: "creator-upload-v1",
  maxSourceBytes: 4 * GIB,
  partSizeBytes: 64 * MIB,
  maxParts: 64,
  maxActiveIntents: 3,
  maxActiveTransfers: 1,
  dailyByteQuota: 12 * GIB,
  intentLifetimeMs: 24 * 60 * 60 * 1000,
  userCreateLimit: 10,
  networkCreateLimit: 30,
  rateLimitWindowSeconds: 15 * 60,
});
