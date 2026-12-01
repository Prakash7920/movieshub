import { makeCreateDraftVideoHandler } from "@/lib/videos/create-draft-video-handler";
import { createDraftVideoForUser } from "@/lib/videos/create-draft-video";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { getApiSession } from "@/lib/security/api-session";

export const runtime = "nodejs";

export const POST = makeCreateDraftVideoHandler({
  getSession: getApiSession,
  createDraftVideo: createDraftVideoForUser,
  rateLimit: consumeRateLimit,
});
