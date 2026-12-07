import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAdminAuditEvent } from "@/lib/security/admin-audit-log";
import type { CreateChannelInput } from "@/lib/validations/channel";

const channelSelect = {
  id: true,
  handle: true,
  name: true,
  description: true,
  status: true,
  createdAt: true,
} satisfies Prisma.ChannelSelect;

type CreatedChannel = Prisma.ChannelGetPayload<{ select: typeof channelSelect }>;
type ChannelDatabase = Pick<PrismaClient, "$transaction" | "channel">;

export type CreateChannelResult =
  | { ok: true; channel: CreatedChannel }
  | { ok: false; reason: "account_not_found" | "account_banned" | "email_not_verified" | "channel_exists" | "handle_taken" | "internal_error" };

export async function createChannelForUser(
  ownerUserId: string,
  input: CreateChannelInput,
  database: ChannelDatabase = prisma,
): Promise<CreateChannelResult> {
  try {
    return await database.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: ownerUserId },
        select: { id: true, email: true, role: true, isBanned: true, isEmailVerified: true },
      });
      if (!user) return { ok: false, reason: "account_not_found" };
      if (user.isBanned) return { ok: false, reason: "account_banned" };
      if (!user.isEmailVerified) return { ok: false, reason: "email_not_verified" };

      const ownedChannel = await tx.channel.findUnique({
        where: { ownerUserId },
        select: { id: true },
      });
      if (ownedChannel) return { ok: false, reason: "channel_exists" };

      const matchingHandle = await tx.channel.findUnique({
        where: { handle: input.handle },
        select: { id: true },
      });
      if (matchingHandle) return { ok: false, reason: "handle_taken" };

      const channel = await tx.channel.create({
        data: {
          ownerUserId,
          name: input.name,
          handle: input.handle,
          description: input.description,
        },
        select: channelSelect,
      });

      await writeAdminAuditEvent(tx, {
        actorUserId: ownerUserId,
        action: "CHANNEL_CREATED",
        resourceType: "CHANNEL",
        resourceId: channel.id,
        metadata: { handle: channel.handle },
      });

      return { ok: true, channel };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      try {
        const ownedChannel = await database.channel.findUnique({
          where: { ownerUserId },
          select: { id: true },
        });
        return ownedChannel
          ? { ok: false, reason: "channel_exists" }
          : { ok: false, reason: "handle_taken" };
      } catch {
        return { ok: false, reason: "internal_error" };
      }
    }
    return { ok: false, reason: "internal_error" };
  }
}
