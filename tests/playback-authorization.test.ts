import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluatePlaybackAuthorization,
  type PlaybackAuthorizationContext,
  type PlaybackReleaseDecision,
} from "../lib/playback/playback-authorization";
import type { PlaybackVersionBinding } from "../lib/playback/playback-delivery-adapter";
import { authorizePlayback as authorizePlaybackWithBinding } from "../lib/playback/playback-authorization";
import { PLAYBACK_GRANT_TTL_SECONDS } from "../lib/playback/playback-delivery-adapter";
import { FakePlaybackDeliveryAdapter } from "./helpers/fake-playback-delivery-adapter";

const NOW = new Date("2026-12-06T12:00:00.000Z");
const OWNER_ID = "owner-1";
const VIDEO_ID = "video-1";
const ASSET_ID = "asset-1";
const CHANNEL_ID = "channel-1";
const SHA256 = "a".repeat(64);

const VERSION_BINDING: PlaybackVersionBinding = {
  sourceVersion: {
    id: "source-version-1",
    storageObjectKey: "private/source/source-1.mp4",
    storageObjectVersion: "source-object-version-1",
    sha256: SHA256,
  },
  renditions: [{
    id: "rendition-version-1",
    sourceVersionId: "source-version-1",
    profileKey: "hls-720p",
    revision: 1,
    storageObjectKey: "private/renditions/rendition-1/index.m3u8",
    storageObjectVersion: "rendition-object-version-1",
    sha256: "b".repeat(64),
    fileSizeBytes: "512",
    mimeType: "application/vnd.apple.mpegurl",
  }],
};

function authorizePlayback(
  input: PlaybackAuthorizationContext,
  delivery: FakePlaybackDeliveryAdapter,
  binding: PlaybackVersionBinding | null = VERSION_BINDING,
) {
  return authorizePlaybackWithBinding(input, delivery, binding);
}

function allowDecision(overrides: Partial<PlaybackReleaseDecision> = {}): PlaybackReleaseDecision {
  return {
    decision: "ALLOW",
    policyVersion: "trust-policy-v1",
    decidedByUserId: "moderator-1",
    reviewerAuthorized: true,
    decidedAt: new Date("2026-12-05T12:00:00.000Z"),
    ...overrides,
  };
}

function context(overrides: Partial<PlaybackAuthorizationContext> = {}): PlaybackAuthorizationContext {
  return {
    now: new Date(NOW),
    video: {
      id: VIDEO_ID,
      ownerUserId: OWNER_ID,
      channelId: CHANNEL_ID,
      visibility: "PUBLIC",
      status: "READY",
      publishedAt: new Date("2026-12-05T10:00:00.000Z"),
    },
    asset: {
      id: ASSET_ID,
      videoId: VIDEO_ID,
      status: "READY",
      sourceSha256: SHA256,
    },
    channel: {
      id: CHANNEL_ID,
      ownerUserId: OWNER_ID,
      status: "ACTIVE",
    },
    owner: {
      id: OWNER_ID,
      isBanned: false,
      isEmailVerified: true,
    },
    viewer: null,
    unlistedShareCredentialValid: false,
    moderationRelease: allowDecision(),
    copyrightRelease: allowDecision({ policyVersion: "copyright-policy-v1" }),
    ...overrides,
  };
}

function viewer(overrides: Partial<NonNullable<PlaybackAuthorizationContext["viewer"]>> = {}) {
  return {
    id: "viewer-1",
    sessionValid: true,
    isBanned: false,
    isEmailVerified: true,
    ...overrides,
  };
}

function expectDenied(
  input: PlaybackAuthorizationContext,
  expectedCode: string,
): void {
  const result = evaluatePlaybackAuthorization(input);
  assert.deepEqual(result, { allowed: false, code: expectedCode });
}

test("public READY video permits anonymous playback after both release decisions", async () => {
  const delivery = new FakePlaybackDeliveryAdapter();
  const result = await authorizePlayback(context(), delivery);

  assert.equal(result.ok, true);
  assert.equal(delivery.calls.length, 1);
  assert.equal(delivery.calls[0].videoId, VIDEO_ID);
  assert.equal(delivery.calls[0].assetId, ASSET_ID);
});

test("public READY video permits an eligible signed-in viewer", async () => {
  const delivery = new FakePlaybackDeliveryAdapter();
  const result = await authorizePlayback(context({ viewer: viewer() }), delivery);

  assert.equal(result.ok, true);
  assert.equal(delivery.calls.length, 1);
});

test("unlisted playback requires a validated share credential for non-owners", async () => {
  const base = context({ video: { ...context().video!, visibility: "UNLISTED" } });
  expectDenied(base, "UNLISTED_CREDENTIAL_REQUIRED");

  const delivery = new FakePlaybackDeliveryAdapter();
  const result = await authorizePlayback(
    { ...base, unlistedShareCredentialValid: true, viewer: viewer() },
    delivery,
  );
  assert.equal(result.ok, true);
  assert.equal(delivery.calls.length, 1);
});

test("unlisted owner playback does not require a share credential", async () => {
  const base = context({
    video: { ...context().video!, visibility: "UNLISTED" },
    viewer: viewer({ id: OWNER_ID }),
  });
  const delivery = new FakePlaybackDeliveryAdapter();
  const result = await authorizePlayback(base, delivery);

  assert.equal(result.ok, true);
  assert.equal(delivery.calls.length, 1);
});

test("private video is owner-only and owner preview does not require publication", async () => {
  const privateContext = context({
    video: { ...context().video!, visibility: "PRIVATE", publishedAt: null },
    viewer: viewer({ id: OWNER_ID }),
  });
  const delivery = new FakePlaybackDeliveryAdapter();
  const ownerResult = await authorizePlayback(privateContext, delivery);
  assert.equal(ownerResult.ok, true);
  assert.equal(delivery.calls.length, 1);

  const otherViewer = context({
    video: { ...context().video!, visibility: "PRIVATE", publishedAt: null },
    viewer: viewer(),
  });
  expectDenied(otherViewer, "PRIVATE_OWNER_ONLY");

  const anonymous = context({
    video: { ...context().video!, visibility: "PRIVATE", publishedAt: null },
  });
  expectDenied(anonymous, "PRIVATE_OWNER_ONLY");
});

test("missing videos and unknown visibility values fail closed", () => {
  expectDenied(context({ video: null }), "VIDEO_NOT_FOUND");
  expectDenied(
    context({
      video: { ...context().video!, visibility: "UNLISTED_OR_PRIVATE" as "PUBLIC" | "UNLISTED" | "PRIVATE" },
    }),
    "VIDEO_VISIBILITY_INVALID",
  );
});

test("non-READY video states fail closed", () => {
  for (const status of ["DRAFT", "PROCESSING", "FAILED", "BLOCKED", "REMOVED"] as const) {
    expectDenied(
      context({ video: { ...context().video!, status } }),
      "VIDEO_NOT_READY",
    );
  }
});

test("non-READY asset states and a missing asset fail closed", () => {
  for (const status of ["QUARANTINED", "SCANNING", "TRANSCODING", "FAILED", "REMOVED"] as const) {
    expectDenied(
      context({ asset: { ...context().asset!, status } }),
      "ASSET_NOT_READY",
    );
  }
  expectDenied(context({ asset: null }), "ASSET_NOT_READY");
});

test("asset must belong to this video and have a valid SHA-256 reference", () => {
  expectDenied(
    context({ asset: { ...context().asset!, videoId: "different-video" } }),
    "ASSET_REFERENCE_INVALID",
  );
  expectDenied(
    context({ asset: { ...context().asset!, id: "" } }),
    "ASSET_REFERENCE_INVALID",
  );
  expectDenied(
    context({ asset: { ...context().asset!, sourceSha256: "not-a-digest" } }),
    "ASSET_REFERENCE_INVALID",
  );
});

test("public and unlisted videos must have a publication timestamp", () => {
  expectDenied(
    context({ video: { ...context().video!, publishedAt: null } }),
    "VIDEO_NOT_PUBLISHED",
  );
  expectDenied(
    context({
      video: {
        ...context().video!,
        visibility: "UNLISTED",
        publishedAt: new Date("2026-12-07T00:00:00.000Z"),
      },
      unlistedShareCredentialValid: true,
    }),
    "VIDEO_NOT_PUBLISHED",
  );
});

test("suspended, closed, missing or mismatched channels fail closed", () => {
  for (const status of ["SUSPENDED", "CLOSED"] as const) {
    expectDenied(
      context({ channel: { ...context().channel!, status } }),
      "CHANNEL_NOT_ACTIVE",
    );
  }
  expectDenied(context({ channel: null }), "CHANNEL_NOT_ACTIVE");
  expectDenied(
    context({ channel: { ...context().channel!, id: "wrong-channel" } }),
    "CHANNEL_NOT_ACTIVE",
  );
  expectDenied(
    context({ channel: { ...context().channel!, ownerUserId: "wrong-owner" } }),
    "CHANNEL_NOT_ACTIVE",
  );
});

test("missing, banned, unverified or mismatched owners fail closed", () => {
  expectDenied(context({ owner: null }), "OWNER_NOT_ELIGIBLE");
  expectDenied(
    context({ owner: { ...context().owner!, isBanned: true } }),
    "OWNER_NOT_ELIGIBLE",
  );
  expectDenied(
    context({ owner: { ...context().owner!, isEmailVerified: false } }),
    "OWNER_NOT_ELIGIBLE",
  );
  expectDenied(
    context({ owner: { ...context().owner!, id: "different-owner" } }),
    "OWNER_NOT_ELIGIBLE",
  );
});

test("banned, unverified or invalid signed-in viewers fail closed", () => {
  expectDenied(
    context({ viewer: viewer({ isBanned: true }) }),
    "VIEWER_NOT_ELIGIBLE",
  );
  expectDenied(
    context({ viewer: viewer({ isEmailVerified: false }) }),
    "VIEWER_NOT_ELIGIBLE",
  );
  expectDenied(
    context({ viewer: viewer({ sessionValid: false }) }),
    "VIEWER_NOT_ELIGIBLE",
  );
  expectDenied(
    context({ viewer: viewer({ id: "" }) }),
    "VIEWER_NOT_ELIGIBLE",
  );
});

test("moderation release is mandatory, explicit, complete and not future-dated", () => {
  expectDenied(context({ moderationRelease: null }), "MODERATION_NOT_RELEASED");
  for (const decision of ["HOLD", "REMOVE"] as const) {
    expectDenied(
      context({ moderationRelease: allowDecision({ decision }) }),
      "MODERATION_NOT_RELEASED",
    );
  }
  expectDenied(
    context({ moderationRelease: allowDecision({ policyVersion: " " }) }),
    "MODERATION_NOT_RELEASED",
  );
  expectDenied(
    context({ moderationRelease: allowDecision({ decidedByUserId: "" }) }),
    "MODERATION_NOT_RELEASED",
  );
  expectDenied(
    context({ moderationRelease: allowDecision({ reviewerAuthorized: false }) }),
    "MODERATION_NOT_RELEASED",
  );
  expectDenied(
    context({ moderationRelease: allowDecision({ decidedAt: new Date("2026-12-07T00:00:00.000Z") }) }),
    "MODERATION_NOT_RELEASED",
  );
});

test("copyright release is independently mandatory and explicit", () => {
  expectDenied(context({ copyrightRelease: null }), "COPYRIGHT_NOT_RELEASED");
  for (const decision of ["HOLD", "REMOVE"] as const) {
    expectDenied(
      context({ copyrightRelease: allowDecision({ decision }) }),
      "COPYRIGHT_NOT_RELEASED",
    );
  }
  expectDenied(
    context({ copyrightRelease: allowDecision({ policyVersion: "" }) }),
    "COPYRIGHT_NOT_RELEASED",
  );
  expectDenied(
    context({ copyrightRelease: allowDecision({ reviewerAuthorized: false }) }),
    "COPYRIGHT_NOT_RELEASED",
  );
  expectDenied(
    context({ copyrightRelease: allowDecision({ decidedAt: new Date("invalid") }) }),
    "COPYRIGHT_NOT_RELEASED",
  );
});

test("invalid authorization clock fails closed", () => {
  expectDenied(context({ now: new Date("invalid") }), "INVALID_AUTHORIZATION_CONTEXT");
});

test("no delivery adapter is called for any denied decision", async () => {
  const delivery = new FakePlaybackDeliveryAdapter();
  const denied = await authorizePlayback(
    context({ video: { ...context().video!, status: "BLOCKED" } }),
    delivery,
  );
  assert.deepEqual(denied, { ok: false, code: "VIDEO_NOT_READY" });
  assert.equal(delivery.calls.length, 0);
});

test("provider grant requires an exact source version and at least one bound rendition", async () => {
  const missing = new FakePlaybackDeliveryAdapter();
  assert.deepEqual(await authorizePlaybackWithBinding(context(), missing, null), {
    ok: false,
    code: "VERSION_BINDING_INVALID",
  });
  assert.equal(missing.calls.length, 0);

  const noRenditions = new FakePlaybackDeliveryAdapter();
  assert.deepEqual(await authorizePlaybackWithBinding(context(), noRenditions, {
    ...VERSION_BINDING,
    renditions: [],
  }), { ok: false, code: "VERSION_BINDING_INVALID" });
  assert.equal(noRenditions.calls.length, 0);

  const wrongSourceDigest = new FakePlaybackDeliveryAdapter();
  assert.deepEqual(await authorizePlaybackWithBinding(context(), wrongSourceDigest, {
    ...VERSION_BINDING,
    sourceVersion: { ...VERSION_BINDING.sourceVersion, sha256: "c".repeat(64) },
  }), { ok: false, code: "VERSION_BINDING_INVALID" });
  assert.equal(wrongSourceDigest.calls.length, 0);

  const crossSourceRendition = new FakePlaybackDeliveryAdapter();
  assert.deepEqual(await authorizePlaybackWithBinding(context(), crossSourceRendition, {
    ...VERSION_BINDING,
    renditions: [{
      ...VERSION_BINDING.renditions[0],
      sourceVersionId: "another-source-version",
    }],
  }), { ok: false, code: "VERSION_BINDING_INVALID" });
  assert.equal(crossSourceRendition.calls.length, 0);

  const duplicateProfile = new FakePlaybackDeliveryAdapter();
  assert.deepEqual(await authorizePlaybackWithBinding(context(), duplicateProfile, {
    ...VERSION_BINDING,
    renditions: [
      VERSION_BINDING.renditions[0],
      { ...VERSION_BINDING.renditions[0], id: "rendition-version-2", revision: 2 },
    ],
  }), { ok: false, code: "VERSION_BINDING_INVALID" });
  assert.equal(duplicateProfile.calls.length, 0);
});

test("fake delivery grant is scoped, opaque and expires within five minutes", async () => {
  const delivery = new FakePlaybackDeliveryAdapter();
  const result = await authorizePlayback(context(), delivery);
  assert.equal(result.ok, true);
  assert.equal(delivery.calls.length, 1);

  const request = delivery.calls[0];
  assert.equal(request.audience, "nexafilm-hls-playback");
  assert.deepEqual(request.scopes, ["manifest", "variant-playlist", "segment", "subtitle"]);
  assert.equal(request.videoId, VIDEO_ID);
  assert.equal(request.assetId, ASSET_ID);
  assert.equal(request.assetSha256, SHA256);
  assert.deepEqual(request.sourceVersion, VERSION_BINDING.sourceVersion);
  assert.deepEqual(request.renditions, VERSION_BINDING.renditions);
  assert.equal(
    request.expiresAt.getTime() - NOW.getTime(),
    PLAYBACK_GRANT_TTL_SECONDS * 1000,
  );
  assert.deepEqual(Object.keys(request).sort(), [
    "assetId",
    "assetSha256",
    "audience",
    "expiresAt",
    "renditions",
    "scopes",
    "sourceVersion",
    "videoId",
  ]);

  if (result.ok) {
    assert.equal(result.grant.opaqueGrantReference, "fake-playback-grant-1");
    assert.equal(result.grant.adapterKind, "fake");
    assert.equal("url" in result.grant, false);
    assert.equal("token" in result.grant, false);
  }
});

test("delivery errors and unsafe grant expiries fail closed", async () => {
  const failing = new FakePlaybackDeliveryAdapter({ shouldThrow: true });
  assert.deepEqual(await authorizePlayback(context(), failing), {
    ok: false,
    code: "DELIVERY_UNAVAILABLE",
  });

  const tooLong = new FakePlaybackDeliveryAdapter({
    expiresAtOverride: new Date(NOW.getTime() + (PLAYBACK_GRANT_TTL_SECONDS + 1) * 1000),
  });
  assert.deepEqual(await authorizePlayback(context(), tooLong), {
    ok: false,
    code: "DELIVERY_UNAVAILABLE",
  });

  const alreadyExpired = new FakePlaybackDeliveryAdapter({
    expiresAtOverride: new Date(NOW),
  });
  assert.deepEqual(await authorizePlayback(context(), alreadyExpired), {
    ok: false,
    code: "DELIVERY_UNAVAILABLE",
  });

  const emptyReference = new FakePlaybackDeliveryAdapter({ opaqueGrantReference: "" });
  assert.deepEqual(await authorizePlayback(context(), emptyReference), {
    ok: false,
    code: "DELIVERY_UNAVAILABLE",
  });

  const urlShapedReference = new FakePlaybackDeliveryAdapter({
    opaqueGrantReference: "https://example.invalid/playback",
  });
  assert.deepEqual(await authorizePlayback(context(), urlShapedReference), {
    ok: false,
    code: "DELIVERY_UNAVAILABLE",
  });
});
