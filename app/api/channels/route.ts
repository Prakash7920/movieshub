import { makeCreateChannelHandler } from "@/lib/channels/create-channel-handler";
import { createChannelForUser } from "@/lib/channels/create-channel";
import { getApiSession } from "@/lib/security/api-session";

export const runtime = "nodejs";

export const POST = makeCreateChannelHandler({
  getSession: getApiSession,
  createChannel: createChannelForUser,
});
