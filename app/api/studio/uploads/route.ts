import { makeCreateUploadIntentHandler } from "@/lib/uploads/create-upload-intent-handler";
import { createUploadIntentForUser } from "@/lib/uploads/create-upload-intent";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { getApiSession } from "@/lib/security/api-session";

export const runtime = "nodejs";
export const maxDuration = 30;

export const POST = makeCreateUploadIntentHandler({
  getSession: getApiSession,
  createUploadIntent: createUploadIntentForUser,
  rateLimit: consumeRateLimit,
});
