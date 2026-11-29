import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";
import type { UpdateChannelProfileInput } from "@/lib/validations/channel-profile";

const publicChannelSelect = {
  id: true,
  handle: true,
  name: true,
  description: true,
  status: true,
  createdAt: true,
  _count: { select: { subscribers: true } },
  videos: {
    where: { visibility: "PUBLIC", status: "READY", publishedAt: { not: null } },
    orderBy: { publishedAt: "desc" },
    take: 24,
    select: { id: true, title: true, description: true, category: true, durationSeconds: true, publishedAt: true },
  },
} satisfies Prisma.ChannelSelect;

export type PublicChannelProfile = Prisma.ChannelGetPayload<{ select: typeof publicChannelSelect }>;
type ChannelProfileDatabase = Pick<PrismaClient, "$transaction" | "channel">;

export type UpdateChannelProfileResult =
  | { ok: true; channel: { id: string; handle: string; name: string; description: string | null; updatedAt: Date } }
  | { ok: false; reason: "account_not_found" | "account_banned" | "email_not_verified" | "channel_not_found" | "not_owner" | "internal_error" };

export async function getPublicChannelProfile(
  handle: string,
  database: Pick<PrismaClient, "channel"> = prisma,
): Promise<PublicChannelProfile | null> {
  const normalizedHandle = handle.trim().toLowerCase();
  if (!normalizedHandle) return null;
  const channel = await database.channel.findUnique({ where: { handle: normalizedHandle }, select: publicChannelSelect });
  if (!channel || channel.status !== "ACTIVE") return null;
  return channel;
}

export async function updateOwnedChannelProfile(
  ownerUserId: string,
  handle: string,
  input: UpdateChannelProfileInput,
  database: ChannelProfileDatabase = prisma,
): Promise<UpdateChannelProfileResult> {
  try {
    return await database.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: ownerUserId },
        select: { id: true, isBanned: true, isEmailVerified: true },
      });
      if (!user) return { ok: false, reason: "account_not_found" };
      if (user.isBanned) return { ok: false, reason: "account_banned" };
      if (!user.isEmailVerified) return { ok: false, reason: "email_not_verified" };

      const channel = await tx.channel.findUnique({
        where: { handle: handle.trim().toLowerCase() },
        select: { id: true, handle: true, ownerUserId: true },
      });
      if (!channel) return { ok: false, reason: "channel_not_found" };
      // Admin role intentionally does not grant permission to edit another creator's channel.
      if (channel.ownerUserId !== ownerUserId) return { ok: false, reason: "not_owner" };

      const updated = await tx.channel.update({
        where: { id: channel.id, ownerUserId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        },
        select: { id: true, handle: true, name: true, description: true, updatedAt: true },
      });

      await writeAdminAuditEvent(tx, {
        actorUserId: ownerUserId,
        action: "CHANNEL_PROFILE_UPDATED",
        resourceType: "CHANNEL",
        resourceId: channel.id,
        metadata: {
          changedFields: [
            ...(input.name !== undefined ? ["name"] : []),
            ...(input.description !== undefined ? ["description"] : []),
          ],
        },
      });

      return { ok: true, channel: updated };
    });
  } catch {
    return { ok: false, reason: "internal_error" };
  }
}
