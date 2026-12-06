import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlaybackAuthorizationContext } from "../lib/playback/playback-authorization";
import type {
  PlaybackContextResolution,
  ResolvePlaybackContextInput,
} from "../lib/playback/playback-context-resolver";
import { createPlaybackGrantService } from "../lib/playback/playback-grant-service";
import { FakePlaybackDeliveryAdapter } from "./helpers/fake-playback-delivery-adapter";

const NOW = new Date("2026-12-07T00:00:00.000Z");
const SOURCE_SHA256 = "a".repeat(64);
const SECRET = "d".repeat(64);

function allowContext(overrides: Partial<PlaybackAuthorizationContext> = {}): PlaybackAuthorizationContext {
  const release = {
    decision: "ALLOW" as const,
    policyVersion: "release-policy-v1",
    decidedByUserId: "reviewer-1",
    reviewerAuthorized: true,
    decidedAt: new Date("2026-12-06T00:00:00.000Z"),
  };
  return {
    now: new Date(NOW),
    video: {
      id: "video-1",
      ownerUserId: "owner-1",
      channelId: "channel-1",
      visibility: "PUBLIC",
      status: "READY",
      publishedAt: new Date("2026-12-06T00:00:00.000Z"),
    },
    asset: {
      id: "asset-1",
      videoId: "video-1",
      status: "READY",
      sourceSha256: SOURCE_SHA256,
    },
    channel: { id: "channel-1", ownerUserId: "owner-1", status: "ACTIVE" },
    owner: { id: "owner-1", isBanned: false, isEmailVerified: true },
    viewer: null,
    moderationRelease: release,
    copyrightRelease: { ...release, policyVersion: "copyright-policy-v1" },
    ...overrides,
  };
}

function allowResolution(
  contextOverrides: Partial<PlaybackAuthorizationContext> = {},
  refOverrides: Partial<Extract<PlaybackContextResolution, { ok: true }>["internalVersionRefs"]> = {},
): PlaybackContextResolution {
  const internalVersionRefs: Extract<PlaybackContextResolution, { ok: true }>["internalVersionRefs"] = {
    assetId: "asset-1",
    uploadIntentId: "upload-1",
    sourceVersionId: "source-1",
    sourceObjectKey: "private/source/source-1.mp4",
    sourceObjectVersion: "source-version-exact",
    sourceSha256: SOURCE_SHA256,
    sourceFileSizeBytes: "4096",
    sourceMimeType: "video/mp4",
    renditions: [{
      id: "rendition-720p-r2",
      profileKey: "hls-720p",
      revision: 2,
      storageObjectKey: "private/renditions/720p-r2/index.m3u8",
      storageObjectVersion: "rendition-version-exact-r2",
      sha256: "b".repeat(64),
      fileSizeBytes: "2048",
      mimeType: "application/vnd.apple.mpegurl",
    }],
    moderationDecisionId: "moderation-release-1",
    copyrightDecisionId: "copyright-release-1",
    shareCredentialId: null,
  };
  Object.assign(internalVersionRefs, refOverrides);
  return {
    ok: true,
    context: allowContext(contextOverrides),
    internalVersionRefs,
  };
}

function makeService(
  resolver: (input: ResolvePlaybackContextInput) => Promise<PlaybackContextResolution>,
  delivery = new FakePlaybackDeliveryAdapter(),
) {
  const calls: ResolvePlaybackContextInput[] = [];
  const request = createPlaybackGrantService({
    resolveContext: async (input) => {
      calls.push(input);
      return resolver(input);
    },
    delivery,
  });
  return { request, calls, delivery };
}

test("invalid input is rejected before resolver or delivery access", async () => {
  const fixture = makeService(async () => allowResolution());
  assert.deepEqual(await fixture.request({ videoId: "" }), { ok: false, code: "INVALID_INPUT" });
  assert.deepEqual(await fixture.request({ videoId: "video-1", unlistedShareSecret: "bad" }), {
    ok: false,
    code: "INVALID_INPUT",
  });
  assert.deepEqual(await fixture.request({
    videoId: "video-1",
    unlistedShareSecret: SECRET,
  }), { ok: false, code: "INVALID_INPUT" });
  assert.equal(fixture.calls.length, 0);
  assert.equal(fixture.delivery.calls.length, 0);
});

test("resolver failure is mapped without invoking delivery", async () => {
  const rateLimited = makeService(async () => ({
    ok: false,
    code: "RATE_LIMITED",
    retryAfterSeconds: 30,
  }));
  assert.deepEqual(await rateLimited.request({ videoId: "video-1" }), {
    ok: false,
    code: "RATE_LIMITED",
    retryAfterSeconds: 30,
  });
  assert.equal(rateLimited.delivery.calls.length, 0);

  const privateOrUnknown = makeService(async () => ({ ok: false, code: "VIDEO_NOT_FOUND" }));
  assert.deepEqual(await privateOrUnknown.request({ videoId: "video-1" }), {
    ok: false,
    code: "PLAYBACK_DENIED",
  });
  assert.equal(privateOrUnknown.delivery.calls.length, 0);

  const unavailable = createPlaybackGrantService({
    resolveContext: async () => { throw new Error("internal database details"); },
    delivery: new FakePlaybackDeliveryAdapter(),
  });
  assert.deepEqual(await unavailable({ videoId: "video-1" }), {
    ok: false,
    code: "CONTEXT_UNAVAILABLE",
  });
});

test("authorization denial from trusted context never calls the delivery adapter", async () => {
  const fixture = makeService(async () => allowResolution({ moderationRelease: null }));
  assert.deepEqual(await fixture.request({ videoId: "video-1" }), {
    ok: false,
    code: "PLAYBACK_DENIED",
  });
  assert.equal(fixture.delivery.calls.length, 0);
});

test("missing, changed or incomplete immutable version snapshot fails before delivery", async () => {
  const cases: Array<{
    name: string;
    resolution: PlaybackContextResolution;
  }> = [
    { name: "missing rendition list", resolution: allowResolution({}, { renditions: [] }) },
    { name: "asset identity changed", resolution: allowResolution({}, { assetId: "different-asset" }) },
    { name: "source digest changed", resolution: allowResolution({}, { sourceSha256: "c".repeat(64) }) },
    { name: "source object version missing", resolution: allowResolution({}, { sourceObjectVersion: null }) },
    { name: "source storage key missing", resolution: allowResolution({}, { sourceObjectKey: null }) },
    { name: "source metadata missing", resolution: allowResolution({}, { sourceFileSizeBytes: null }) },
  ];

  for (const item of cases) {
    const fixture = makeService(async () => item.resolution);
    assert.deepEqual(await fixture.request({ videoId: "video-1" }), {
      ok: false,
      code: "VERSION_BINDING_INVALID",
    }, item.name);
    assert.equal(fixture.delivery.calls.length, 0, item.name);
  }
});

test("valid orchestration forwards exact source and latest rendition pins to fake adapter", async () => {
  const fixture = makeService(async () => allowResolution());
  const result = await fixture.request({
    videoId: "video-1",
    unlistedShareSecret: SECRET,
    rateLimitIdentifier: "198.51.100.30",
  });

  assert.equal(result.ok, true);
  assert.deepEqual(fixture.calls, [{
    videoId: "video-1",
    unlistedShareSecret: SECRET,
    rateLimitIdentifier: "198.51.100.30",
  }]);
  assert.equal(fixture.delivery.calls.length, 1);
  const issued = fixture.delivery.calls[0];
  assert.equal(issued.sourceVersion.id, "source-1");
  assert.equal(issued.sourceVersion.storageObjectVersion, "source-version-exact");
  assert.equal(issued.renditions.length, 1);
  assert.equal(issued.renditions[0].id, "rendition-720p-r2");
  assert.equal(issued.renditions[0].revision, 2);
  assert.equal(issued.renditions[0].sourceVersionId, "source-1");
  assert.equal(issued.renditions[0].storageObjectVersion, "rendition-version-exact-r2");

  if (result.ok) {
    assert.equal(result.grant.adapterKind, "fake");
    assert.equal(result.grant.opaqueGrantReference, "fake-playback-grant-1");
    const serialized = JSON.stringify(result);
    for (const internal of [
      "private/source/source-1.mp4",
      "source-version-exact",
      "rendition-version-exact-r2",
      "source-1",
      "rendition-720p-r2",
      SECRET,
    ]) {
      assert.equal(serialized.includes(internal), false, `service result leaked ${internal}`);
    }
  }
});

test("delivery failure returns a safe denial and does not expose provider errors", async () => {
  const fixture = makeService(async () => allowResolution(), new FakePlaybackDeliveryAdapter({ shouldThrow: true }));
  assert.deepEqual(await fixture.request({ videoId: "video-1" }), {
    ok: false,
    code: "DELIVERY_UNAVAILABLE",
  });
});
