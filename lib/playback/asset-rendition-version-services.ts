import type { Prisma, PrismaClient } from "@prisma/client";

export type AssetLineageFailureCode =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "SOURCE_NOT_READY"
  | "SOURCE_MISMATCH"
  | "CONFLICT"
  | "WRITE_FAILED";

export type AssetLineageResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: AssetLineageFailureCode }>;

export type AppendSourceVersionInput = Readonly<{
  assetId: string;
  uploadIntentId: string;
}>;

export type AppendRenditionVersionInput = Readonly<{
  sourceVersionId: string;
  assetId: string;
  profileKey: string;
  storageObjectKey: string;
  storageObjectVersion: string;
  sha256: string;
  fileSizeBytes: bigint;
  mimeType: string;
  durationSeconds?: number | null;
  widthPixels?: number | null;
  heightPixels?: number | null;
  codec?: string | null;
}>;

type Dependencies = Readonly<{
  database: PrismaClient;
}>;

function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128;
}

function nonEmpty(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function isPositiveOptionalInteger(value: number | null | undefined): boolean {
  return value === undefined || value === null || (Number.isSafeInteger(value) && value > 0);
}

function databaseFailure(error: unknown): AssetLineageFailureCode {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (code === "P2002" || code === "P2003" || code === "P2004" || code === "P2010" || code === "P2034") {
      return "CONFLICT";
    }
  }
  return "WRITE_FAILED";
}

async function takeSourceLock(tx: Prisma.TransactionClient, assetId: string): Promise<void> {
  const lockName = "nexafilm-asset-source-version:" + assetId;
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${lockName}))) AS advisory_lock`;
}

async function takeRenditionLock(
  tx: Prisma.TransactionClient,
  sourceVersionId: string,
  profileKey: string,
): Promise<void> {
  const lockName = "nexafilm-rendition-version:" + sourceVersionId + ":" + profileKey;
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${lockName}))) AS advisory_lock`;
}

export function createAssetRenditionVersionServices(dependencies: Dependencies) {
  const database = dependencies.database;

  async function appendSourceVersion(
    input: AppendSourceVersionInput,
  ): Promise<AssetLineageResult<{
    id: string;
    assetId: string;
    videoId: string;
    uploadIntentId: string;
    version: number;
    sourceObjectKey: string;
    sourceObjectVersion: string;
    sourceSha256: string;
    sourceFileSizeBytes: bigint;
    sourceMimeType: string;
  }>> {
    if (!input || !validId(input.assetId) || !validId(input.uploadIntentId)) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    try {
      return await database.$transaction(async (tx) => {
        await takeSourceLock(tx, input.assetId);

        const asset = await tx.videoAsset.findUnique({
          where: { id: input.assetId },
          select: {
            id: true,
            videoId: true,
            storageObjectKey: true,
            sourceSha256: true,
            fileSizeBytes: true,
            mimeType: true,
            durationSeconds: true,
            widthPixels: true,
            heightPixels: true,
          },
        });
        if (!asset) return { ok: false as const, code: "NOT_FOUND" as const };

        const uploadIntent = await tx.uploadIntent.findUnique({
          where: { id: input.uploadIntentId },
          select: {
            id: true,
            videoId: true,
            storageObjectKey: true,
            declaredBytes: true,
            declaredMimeType: true,
            state: true,
            verifiedBytes: true,
            sourceSha256: true,
            objectVersion: true,
            verifiedAt: true,
            completedAt: true,
          },
        });
        if (!uploadIntent) return { ok: false as const, code: "NOT_FOUND" as const };

        const existing = await tx.videoAssetSourceVersion.findUnique({
          where: { uploadIntentId: uploadIntent.id },
          select: { id: true },
        });
        if (existing) return { ok: false as const, code: "CONFLICT" as const };

        if (
          uploadIntent.state !== "COMPLETED" ||
          uploadIntent.verifiedBytes === null ||
          uploadIntent.sourceSha256 === null ||
          uploadIntent.objectVersion === null ||
          uploadIntent.verifiedAt === null ||
          uploadIntent.completedAt === null ||
          uploadIntent.verifiedBytes !== uploadIntent.declaredBytes
        ) {
          return { ok: false as const, code: "SOURCE_NOT_READY" as const };
        }

        if (
          uploadIntent.videoId !== asset.videoId ||
          asset.storageObjectKey !== uploadIntent.storageObjectKey ||
          asset.sourceSha256 !== uploadIntent.sourceSha256 ||
          asset.fileSizeBytes !== uploadIntent.verifiedBytes ||
          asset.mimeType !== uploadIntent.declaredMimeType
        ) {
          return { ok: false as const, code: "SOURCE_MISMATCH" as const };
        }

        const latest = await tx.videoAssetSourceVersion.findFirst({
          where: { assetId: asset.id },
          orderBy: { version: "desc" },
          select: { version: true },
        });
        const version = (latest?.version ?? 0) + 1;

        const created = await tx.videoAssetSourceVersion.create({
          data: {
            assetId: asset.id,
            videoId: asset.videoId,
            uploadIntentId: uploadIntent.id,
            version,
            sourceObjectKey: uploadIntent.storageObjectKey,
            sourceObjectVersion: uploadIntent.objectVersion,
            sourceSha256: uploadIntent.sourceSha256,
            sourceFileSizeBytes: uploadIntent.verifiedBytes,
            sourceMimeType: uploadIntent.declaredMimeType,
            durationSeconds: asset.durationSeconds,
            widthPixels: asset.widthPixels,
            heightPixels: asset.heightPixels,
          },
          select: {
            id: true,
            assetId: true,
            videoId: true,
            uploadIntentId: true,
            version: true,
            sourceObjectKey: true,
            sourceObjectVersion: true,
            sourceSha256: true,
            sourceFileSizeBytes: true,
            sourceMimeType: true,
          },
        });

        return { ok: true as const, value: created };
      }, { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 15000 });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  async function appendRenditionVersion(
    input: AppendRenditionVersionInput,
  ): Promise<AssetLineageResult<{
    id: string;
    assetId: string;
    videoId: string;
    sourceVersionId: string;
    sourceSha256: string;
    profileKey: string;
    revision: number;
    storageObjectKey: string;
    storageObjectVersion: string;
    sha256: string;
    fileSizeBytes: bigint;
    mimeType: string;
  }>> {
    if (
      !input ||
      !validId(input.sourceVersionId) ||
      !validId(input.assetId) ||
      !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(input.profileKey) ||
      input.profileKey.length > 64 ||
      !nonEmpty(input.storageObjectKey, 512) ||
      !nonEmpty(input.storageObjectVersion, 512) ||
      !isSha256(input.sha256) ||
      typeof input.fileSizeBytes !== "bigint" ||
      input.fileSizeBytes <= 0n ||
      !nonEmpty(input.mimeType, 127) ||
      !isPositiveOptionalInteger(input.durationSeconds) ||
      !isPositiveOptionalInteger(input.widthPixels) ||
      !isPositiveOptionalInteger(input.heightPixels) ||
      (input.codec !== undefined && input.codec !== null && !nonEmpty(input.codec, 64))
    ) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    try {
      return await database.$transaction(async (tx) => {
        await takeRenditionLock(tx, input.sourceVersionId, input.profileKey);

        const source = await tx.videoAssetSourceVersion.findUnique({
          where: { id: input.sourceVersionId },
          select: {
            id: true,
            assetId: true,
            videoId: true,
            sourceSha256: true,
          },
        });
        if (!source) return { ok: false as const, code: "NOT_FOUND" as const };
        if (source.assetId !== input.assetId) {
          return { ok: false as const, code: "SOURCE_MISMATCH" as const };
        }

        const latest = await tx.videoRenditionVersion.findFirst({
          where: {
            sourceVersionId: source.id,
            profileKey: input.profileKey,
          },
          orderBy: { revision: "desc" },
          select: { revision: true },
        });
        const revision = (latest?.revision ?? 0) + 1;

        const created = await tx.videoRenditionVersion.create({
          data: {
            assetId: source.assetId,
            videoId: source.videoId,
            sourceVersionId: source.id,
            sourceSha256: source.sourceSha256,
            profileKey: input.profileKey,
            revision,
            storageObjectKey: input.storageObjectKey,
            storageObjectVersion: input.storageObjectVersion,
            sha256: input.sha256,
            fileSizeBytes: input.fileSizeBytes,
            mimeType: input.mimeType,
            durationSeconds: input.durationSeconds ?? null,
            widthPixels: input.widthPixels ?? null,
            heightPixels: input.heightPixels ?? null,
            codec: input.codec ?? null,
          },
          select: {
            id: true,
            assetId: true,
            videoId: true,
            sourceVersionId: true,
            sourceSha256: true,
            profileKey: true,
            revision: true,
            storageObjectKey: true,
            storageObjectVersion: true,
            sha256: true,
            fileSizeBytes: true,
            mimeType: true,
          },
        });

        return { ok: true as const, value: created };
      }, { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 15000 });
    } catch (error) {
      return { ok: false, code: databaseFailure(error) };
    }
  }

  return { appendSourceVersion, appendRenditionVersion };
}
