import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "../lib/prisma";
import { createAssetRenditionVersionServices } from "../lib/playback/asset-rendition-version-services";

const runDatabaseTests = process.env.NEXAFILM_ASSET_LINEAGE_DB_TESTS === "true";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function createFixture() {
  const suffix = randomUUID().replace(/-/g, "");
  const ownerId = "lineage-owner-" + suffix;
  const channelId = "lineage-channel-" + suffix;
  const videoId = "lineage-video-" + suffix;
  const assetId = "lineage-asset-" + suffix;
  const uploadIntentId = "lineage-upload-" + suffix;
  const sourceObjectKey = "quarantine/lineage/" + suffix + "/source.mp4";
  const sourceObjectVersion = "source-version-" + suffix;
  const sourceSha256 = digest("source-bytes:" + suffix);
  const fileSizeBytes = 4096n;
  const mimeType = "video/mp4";
  const verifiedAt = new Date(Date.now() - 60_000);

  await prisma.user.create({
    data: {
      id: ownerId,
      email: "lineage-owner-" + suffix + "@example.invalid",
      isEmailVerified: true,
    },
  });
  await prisma.channel.create({
    data: {
      id: channelId,
      ownerUserId: ownerId,
      handle: "lineage-" + suffix.slice(0, 24),
      name: "Asset lineage test channel",
    },
  });
  await prisma.video.create({
    data: {
      id: videoId,
      channelId,
      title: "Asset lineage test video",
      description: "Disposable PostgreSQL asset-lineage fixture",
      visibility: "PRIVATE",
      status: "DRAFT",
    },
  });
  await prisma.uploadIntent.create({
    data: {
      id: uploadIntentId,
      ownerUserId: ownerId,
      channelId,
      videoId,
      idempotencyKeyHash: digest("idempotency:" + suffix),
      requestFingerprint: digest("fingerprint:" + suffix),
      storageObjectKey: sourceObjectKey,
      declaredBytes: fileSizeBytes,
      declaredMimeType: mimeType,
      displayFilename: "source.mp4",
      policyVersion: "upload-policy-v1",
      state: "COMPLETED",
      expectedPartCount: 1,
      verifiedBytes: fileSizeBytes,
      sourceSha256,
      objectVersion: sourceObjectVersion,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      verifiedAt,
      completedAt: verifiedAt,
    },
  });
  await prisma.videoAsset.create({
    data: {
      id: assetId,
      videoId,
      storageObjectKey: sourceObjectKey,
      sourceSha256,
      fileSizeBytes,
      mimeType,
      durationSeconds: 120,
      widthPixels: 1920,
      heightPixels: 1080,
      status: "READY",
    },
  });

  return {
    ownerId,
    channelId,
    videoId,
    assetId,
    uploadIntentId,
    sourceObjectKey,
    sourceObjectVersion,
    sourceSha256,
    fileSizeBytes,
    mimeType,
    verifiedAt,
  };
}

function services() {
  return createAssetRenditionVersionServices({ database: prisma });
}

function renditionInput(sourceVersionId: string, assetId: string, suffix: string, profileKey = "h264-1080p") {
  return {
    sourceVersionId,
    assetId,
    profileKey,
    storageObjectKey: "private-renditions/" + suffix + "/" + profileKey + ".mp4",
    storageObjectVersion: "rendition-object-version-" + suffix,
    sha256: digest("rendition-bytes:" + suffix),
    fileSizeBytes: 2048n,
    mimeType: "video/mp4",
    durationSeconds: 120,
    widthPixels: 1920,
    heightPixels: 1080,
    codec: "h264",
  } as const;
}

async function appendSecondSource(f: Awaited<ReturnType<typeof createFixture>>) {
  const suffix = randomUUID().replace(/-/g, "");
  const sourceObjectKey = "quarantine/lineage/" + suffix + "/source-v2.mp4";
  const sourceObjectVersion = "source-version-v2-" + suffix;
  const sourceSha256 = digest("source-v2-bytes:" + suffix);
  const fileSizeBytes = 8192n;
  const mimeType = "video/mp4";
  const verifiedAt = new Date(Date.now() - 30_000);

  await prisma.uploadIntent.create({
    data: {
      id: "lineage-upload-v2-" + suffix,
      ownerUserId: f.ownerId,
      channelId: f.channelId,
      videoId: f.videoId,
      idempotencyKeyHash: digest("idempotency-v2:" + suffix),
      requestFingerprint: digest("fingerprint-v2:" + suffix),
      storageObjectKey: sourceObjectKey,
      declaredBytes: fileSizeBytes,
      declaredMimeType: mimeType,
      displayFilename: "source-v2.mp4",
      policyVersion: "upload-policy-v1",
      state: "COMPLETED",
      expectedPartCount: 1,
      verifiedBytes: fileSizeBytes,
      sourceSha256,
      objectVersion: sourceObjectVersion,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      verifiedAt,
      completedAt: verifiedAt,
    },
  });
  await prisma.videoAsset.update({
    where: { id: f.assetId },
    data: {
      storageObjectKey: sourceObjectKey,
      sourceSha256,
      fileSizeBytes,
      mimeType,
      durationSeconds: 122,
      widthPixels: 1920,
      heightPixels: 1080,
    },
  });

  return {
    uploadIntentId: "lineage-upload-v2-" + suffix,
    sourceObjectKey,
    sourceObjectVersion,
    sourceSha256,
    fileSizeBytes,
    mimeType,
  };
}

test("Phase 4.8 PostgreSQL asset lineage: immutable source versions and exact rendition bindings", {
  skip: !runDatabaseTests,
}, async (t) => {
  // These immutable rows are deliberately retained. This suite must run only against the
  // fresh disposable PostgreSQL service created and destroyed by GitHub Actions.
  await t.test("source version snapshots the exact completed upload receipt and rejects duplicate binding", async () => {
    const f = await createFixture();
    const api = services();

    const result = await api.appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: f.uploadIntentId,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.value.assetId, f.assetId);
    assert.equal(result.value.videoId, f.videoId);
    assert.equal(result.value.uploadIntentId, f.uploadIntentId);
    assert.equal(result.value.version, 1);
    assert.equal(result.value.sourceObjectKey, f.sourceObjectKey);
    assert.equal(result.value.sourceObjectVersion, f.sourceObjectVersion);
    assert.equal(result.value.sourceSha256, f.sourceSha256);
    assert.equal(result.value.sourceFileSizeBytes, f.fileSizeBytes);
    assert.equal(result.value.sourceMimeType, f.mimeType);

    const duplicate = await api.appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: f.uploadIntentId,
    });
    assert.deepEqual(duplicate, { ok: false, code: "CONFLICT" });
    assert.equal(await prisma.videoAssetSourceVersion.count({ where: { assetId: f.assetId } }), 1);
  });

  await t.test("uncompleted, unverified or asset-mismatched uploads cannot be bound as source versions", async () => {
    const incomplete = await createFixture();
    await prisma.uploadIntent.update({
      where: { id: incomplete.uploadIntentId },
      data: { state: "RECEIVED" },
    });
    assert.deepEqual(await services().appendSourceVersion({
      assetId: incomplete.assetId,
      uploadIntentId: incomplete.uploadIntentId,
    }), { ok: false, code: "SOURCE_NOT_READY" });
    assert.equal(await prisma.videoAssetSourceVersion.count({ where: { assetId: incomplete.assetId } }), 0);

    const unverified = await createFixture();
    await prisma.uploadIntent.update({
      where: { id: unverified.uploadIntentId },
      data: { objectVersion: null, verifiedAt: null },
    });
    assert.deepEqual(await services().appendSourceVersion({
      assetId: unverified.assetId,
      uploadIntentId: unverified.uploadIntentId,
    }), { ok: false, code: "SOURCE_NOT_READY" });

    const mismatch = await createFixture();
    await prisma.videoAsset.update({
      where: { id: mismatch.assetId },
      data: { sourceSha256: digest("not-the-uploaded-source") },
    });
    assert.deepEqual(await services().appendSourceVersion({
      assetId: mismatch.assetId,
      uploadIntentId: mismatch.uploadIntentId,
    }), { ok: false, code: "SOURCE_MISMATCH" });
    assert.equal(await prisma.videoAssetSourceVersion.count({ where: { assetId: mismatch.assetId } }), 0);
  });

  await t.test("database trigger rejects a skipped source version even when bypassing the service", async () => {
    const f = await createFixture();
    await assert.rejects(() => prisma.videoAssetSourceVersion.create({
      data: {
        assetId: f.assetId,
        videoId: f.videoId,
        uploadIntentId: f.uploadIntentId,
        version: 2,
        sourceObjectKey: f.sourceObjectKey,
        sourceObjectVersion: f.sourceObjectVersion,
        sourceSha256: f.sourceSha256,
        sourceFileSizeBytes: f.fileSizeBytes,
        sourceMimeType: f.mimeType,
        durationSeconds: 120,
        widthPixels: 1920,
        heightPixels: 1080,
      },
    }));

    const first = await services().appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: f.uploadIntentId,
    });
    assert.equal(first.ok, true);
    if (first.ok) assert.equal(first.value.version, 1);
  });

  await t.test("renditions bind exact source ID, asset, video and source digest with per-profile revisions", async () => {
    const f = await createFixture();
    const source = await services().appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: f.uploadIntentId,
    });
    assert.equal(source.ok, true);
    if (!source.ok) return;

    const api = services();
    const first = await api.appendRenditionVersion(renditionInput(source.value.id, f.assetId, "r1"));
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.value.revision, 1);
    assert.equal(first.value.sourceVersionId, source.value.id);
    assert.equal(first.value.assetId, f.assetId);
    assert.equal(first.value.videoId, f.videoId);
    assert.equal(first.value.sourceSha256, f.sourceSha256);

    const second = await api.appendRenditionVersion(renditionInput(source.value.id, f.assetId, "r2"));
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.value.revision, 2);
    assert.equal(second.value.sourceVersionId, source.value.id);

    const alternateProfile = await api.appendRenditionVersion(
      renditionInput(source.value.id, f.assetId, "alternate", "h264-720p"),
    );
    assert.equal(alternateProfile.ok, true);
    if (alternateProfile.ok) assert.equal(alternateProfile.value.revision, 1);

    const rows = await prisma.videoRenditionVersion.findMany({
      where: { sourceVersionId: source.value.id },
      orderBy: [{ profileKey: "asc" }, { revision: "asc" }],
    });
    assert.equal(rows.length, 3);
    assert.deepEqual(
      rows.filter((row) => row.profileKey === "h264-1080p").map((row) => row.revision),
      [1, 2],
    );
  });

  await t.test("new source upload appends a new source version without retargeting prior renditions", async () => {
    const f = await createFixture();
    const api = services();
    const sourceV1 = await api.appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: f.uploadIntentId,
    });
    assert.equal(sourceV1.ok, true);
    if (!sourceV1.ok) return;

    const renditionV1 = await api.appendRenditionVersion(
      renditionInput(sourceV1.value.id, f.assetId, "source-one-rendition"),
    );
    assert.equal(renditionV1.ok, true);
    if (!renditionV1.ok) return;

    const nextUpload = await appendSecondSource(f);
    const sourceV2 = await api.appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: nextUpload.uploadIntentId,
    });
    assert.equal(sourceV2.ok, true);
    if (!sourceV2.ok) return;
    assert.equal(sourceV2.value.version, 2);
    assert.notEqual(sourceV2.value.sourceSha256, sourceV1.value.sourceSha256);
    assert.equal(sourceV2.value.sourceObjectVersion, nextUpload.sourceObjectVersion);

    const oldRenditionAfterSourceChange = await prisma.videoRenditionVersion.findUniqueOrThrow({
      where: { id: renditionV1.value.id },
    });
    assert.equal(oldRenditionAfterSourceChange.sourceVersionId, sourceV1.value.id);
    assert.equal(oldRenditionAfterSourceChange.sourceSha256, sourceV1.value.sourceSha256);

    const renditionV2 = await api.appendRenditionVersion(
      renditionInput(sourceV2.value.id, f.assetId, "source-two-rendition"),
    );
    assert.equal(renditionV2.ok, true);
    if (renditionV2.ok) {
      assert.equal(renditionV2.value.sourceVersionId, sourceV2.value.id);
      assert.equal(renditionV2.value.sourceSha256, sourceV2.value.sourceSha256);
    }
  });

  await t.test("cross-asset rendition references and malformed rendition metadata are rejected", async () => {
    const first = await createFixture();
    const second = await createFixture();
    const firstSource = await services().appendSourceVersion({
      assetId: first.assetId,
      uploadIntentId: first.uploadIntentId,
    });
    assert.equal(firstSource.ok, true);
    if (!firstSource.ok) return;

    assert.deepEqual(await services().appendRenditionVersion(
      renditionInput(firstSource.value.id, second.assetId, "wrong-asset"),
    ), { ok: false, code: "SOURCE_MISMATCH" });

    const wrongBinding = renditionInput(firstSource.value.id, second.assetId, "db-wrong-asset");
    await assert.rejects(() => prisma.videoRenditionVersion.create({
      data: {
        ...wrongBinding,
        videoId: second.videoId,
        sourceSha256: firstSource.value.sourceSha256,
        revision: 1,
      },
    }));

    const wrongDigest = renditionInput(firstSource.value.id, first.assetId, "db-wrong-digest");
    await assert.rejects(() => prisma.videoRenditionVersion.create({
      data: {
        ...wrongDigest,
        videoId: first.videoId,
        sourceSha256: digest("not-the-source-version-hash"),
        revision: 1,
      },
    }));

    assert.deepEqual(await services().appendRenditionVersion({
      ...renditionInput(firstSource.value.id, first.assetId, "bad-profile"),
      profileKey: "H264 1080P",
    }), { ok: false, code: "INVALID_INPUT" });
    assert.deepEqual(await services().appendRenditionVersion({
      ...renditionInput(firstSource.value.id, first.assetId, "bad-digest"),
      sha256: "not-a-sha256",
    }), { ok: false, code: "INVALID_INPUT" });
    assert.deepEqual(await services().appendRenditionVersion({
      ...renditionInput(firstSource.value.id, first.assetId, "bad-size"),
      fileSizeBytes: 0n,
    }), { ok: false, code: "INVALID_INPUT" });

    const count = await prisma.videoRenditionVersion.count({ where: { sourceVersionId: firstSource.value.id } });
    assert.equal(count, 0);
  });

  await t.test("concurrent rendition appends serialize revisions without collisions", async () => {
    const f = await createFixture();
    const source = await services().appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: f.uploadIntentId,
    });
    assert.equal(source.ok, true);
    if (!source.ok) return;

    const results = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        services().appendRenditionVersion(
          renditionInput(source.value.id, f.assetId, "parallel-" + index),
        ),
      ),
    );
    assert.equal(results.every((result) => result.ok), true);
    const revisions = results.flatMap((result) => result.ok ? [result.value.revision] : []);
    assert.deepEqual(revisions.sort((a, b) => a - b), [1, 2, 3, 4]);
  });

  await t.test("concurrent duplicate source binding yields one immutable source version", async () => {
    const f = await createFixture();
    const results = await Promise.all([
      services().appendSourceVersion({ assetId: f.assetId, uploadIntentId: f.uploadIntentId }),
      services().appendSourceVersion({ assetId: f.assetId, uploadIntentId: f.uploadIntentId }),
    ]);
    assert.equal(results.filter((result) => result.ok).length, 1);
    assert.equal(results.filter((result) => !result.ok && result.code === "CONFLICT").length, 1);
    assert.equal(await prisma.videoAssetSourceVersion.count({ where: { assetId: f.assetId } }), 1);
  });

  await t.test("source and rendition rows reject UPDATE, DELETE and TRUNCATE", async () => {
    const f = await createFixture();
    const source = await services().appendSourceVersion({
      assetId: f.assetId,
      uploadIntentId: f.uploadIntentId,
    });
    assert.equal(source.ok, true);
    if (!source.ok) return;
    const rendition = await services().appendRenditionVersion(
      renditionInput(source.value.id, f.assetId, "immutable"),
    );
    assert.equal(rendition.ok, true);
    if (!rendition.ok) return;

    await assert.rejects(() => prisma.videoAssetSourceVersion.update({
      where: { id: source.value.id },
      data: { sourceSha256: digest("mutated-source") },
    }));
    await assert.rejects(() => prisma.videoAssetSourceVersion.delete({
      where: { id: source.value.id },
    }));
    await assert.rejects(() => prisma.videoRenditionVersion.update({
      where: { id: rendition.value.id },
      data: { sha256: digest("mutated-rendition") },
    }));
    await assert.rejects(() => prisma.videoRenditionVersion.delete({
      where: { id: rendition.value.id },
    }));

    await assert.rejects(() => prisma.$executeRawUnsafe('TRUNCATE TABLE "VideoRenditionVersion"'));
    await assert.rejects(() => prisma.$executeRawUnsafe('TRUNCATE TABLE "VideoAssetSourceVersion" CASCADE'));

    assert.equal(await prisma.videoAssetSourceVersion.count({ where: { id: source.value.id } }), 1);
    assert.equal(await prisma.videoRenditionVersion.count({ where: { id: rendition.value.id } }), 1);
  });
});
