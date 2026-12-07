import { getPublicChannelProfile, updateOwnedChannelProfile } from "@/lib/channels/channel-profile";
import { makeGetPublicChannelHandler, makeUpdateChannelProfileHandler } from "@/lib/channels/channel-profile-handler";
import { getApiSession } from "@/lib/security/api-session";

export const runtime = "nodejs";

export const GET = makeGetPublicChannelHandler(getPublicChannelProfile);
export const PATCH = makeUpdateChannelProfileHandler({
  getSession: getApiSession,
  updateProfile: updateOwnedChannelProfile,
});
