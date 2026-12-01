import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";
import type { CreateDraftVideoInput } from "@/lib/validations/draft-video";

const draftVideoSelect = {
  id: true,
  title: true,
  description: true,
  visibility: true,
  status: true,
  format: true,
  originalLanguage: true,
  category: true,
  tags: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.VideoSelect;

type DraftVideoProjection = Prisma.VideoGetPayload<{ select: typeof draftVideoSelect }>;
type DraftVideoDatabase = Pick<PrismaClient, "$transaction">;

export type CreateDraftVideoResult =
  | { ok: true; video: DraftVideoProjection }
  | { ok: false; reason:
      | "account_not_found"
      | "account_banned"
      | "email_not_verified"
      | "channel_not_found"
      | "channel_inactive"
      | "internal_error"
    };

export async function createDraftVideoForUser(
  ownerUserId: string,
  input: CreateDraftVideoInput,
  database: DraftVideoDatabase = prisma,
): Promise<CreateDraftVideoResult> {
  if (!ownerUserId) return { ok: false, reason: "account_not_found" };

  try {
    return await database.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({
        where: { id: ownerUserId },
        select: { id: true, isEmailVerified: true, isBanned: true },
      });
      if (!actor) return { ok: false as const, reason: "account_not_found" as const };
      if (actor.isBanned) return { ok: false as const, reason: "account_banned" as const };
      if (!actor.isEmailVerified) return { ok: false as const, reason: "email_not_verified" as const };

      // Resolve the channel only from the authenticated session identity.
      const channel = await tx.channel.findUnique({
        where: { ownerUserId },
        select: { id: true, status: true },
      });
      if (!channel) return { ok: false as const, reason: "channel_not_found" as const };
      if (channel.status !== "ACTIVE") return { ok: false as const, reason: "channel_inactive" as const };

      const video = await tx.video.create({
        data: {
          channelId: channel.id,
          title: input.title,
          description: input.description,
          format: input.format,
          originalLanguage: input.originalLanguage,
          category: input.category,
          tags: input.tags,
          visibility: "PRIVATE",
          status: "DRAFT",
          publishedAt: null,
        },
        select: draftVideoSelect,
      });

      await writeAdminAuditEvent(tx, {
        actorUserId: ownerUserId,
        action: "VIDEO_DRAFT_CREATED",
        resourceType: "VIDEO",
        resourceId: video.id,
        metadata: {
          format: video.format,
          originalLanguage: video.originalLanguage,
          tagCount: video.tags.length,
        },
      });

      return { ok: true as const, video };
    });
  } catch {
    return { ok: false, reason: "internal_error" };
  }
}
