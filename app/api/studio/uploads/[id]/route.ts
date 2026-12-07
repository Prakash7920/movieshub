import { cancelUploadIntentForUser, getUploadIntentStatusForUser } from "@/lib/uploads/upload-intent-lifecycle";
import { makeUploadIntentLifecycleHandlers } from "@/lib/uploads/upload-intent-lifecycle-handler";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { getApiSession } from "@/lib/security/api-session";

export const runtime = "nodejs";

const handlers = makeUploadIntentLifecycleHandlers({
  getSession: getApiSession,
  getStatus: getUploadIntentStatusForUser,
  cancel: cancelUploadIntentForUser,
  rateLimit: consumeRateLimit,
});

export const GET = handlers.GET;
export const DELETE = handlers.DELETE;
