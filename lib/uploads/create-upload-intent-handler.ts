import { NextResponse } from "next/server";
import {
  createUploadIntentForUser,
  type CreateUploadIntentResult,
} from "@/lib/uploads/create-upload-intent";
import { consumeRateLimit, type RateLimitResult } from "@/lib/security/rate-limit";
import { hasValidJsonContentType, isSameOriginRequest } from "@/lib/security/request-guards";
import { logSafeError } from "@/lib/security/safe-log";
import { createUploadIntentSchema, isValidIdempotencyKey } from "@/lib/validations/upload-intent";
import { UPLOAD_POLICY_V1 } from "@/lib/uploads/upload-policy";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

type UploadSession = { user?: { id?: string } } | null;
type HandlerDependencies = {
  getSession: () => Promise<UploadSession>;
  createUploadIntent: (
    ownerUserId: string,
    input: ReturnType<typeof createUploadIntentSchema.parse>,
    idempotencyKey: string,
  ) => Promise<CreateUploadIntentResult>;
  rateLimit: (scope: string, identifier: string, limit: number, windowSeconds: number) => Promise<RateLimitResult>;
};

function getClientIp(request: Request): string | null {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
  const forwarded = request.headers.get("x-forwarded-for");
  if (!forwarded) return null;
  const candidate = forwarded.split(",").map((part) => part.trim()).filter(Boolean).at(-1);
  return candidate ? candidate.slice(0, 128) : null;
}

function tooManyRequests(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    { error: "Too many upload-intent requests. Please retry later." },
    { status: 429, headers: { ...PRIVATE_HEADERS, "Retry-After": String(retryAfterSeconds) } },
  );
}

export function makeCreateUploadIntentHandler(dependencies: HandlerDependencies) {
  return async function POST(request: Request): Promise<NextResponse> {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: PRIVATE_HEADERS });
    }
    if (!(await hasValidJsonContentType(request, 16 * 1024))) {
      return NextResponse.json({ error: "A valid JSON request under 16 KiB is required." }, { status: 415, headers: PRIVATE_HEADERS });
    }

    try {
      const session = await dependencies.getSession();
      const ownerUserId = session?.user?.id;
      if (!ownerUserId) {
        return NextResponse.json({ error: "Please sign in to create an upload intent." }, { status: 401, headers: PRIVATE_HEADERS });
      }

      const userLimit = await dependencies.rateLimit(
        "upload-intent-user", ownerUserId, UPLOAD_POLICY_V1.userCreateLimit, UPLOAD_POLICY_V1.rateLimitWindowSeconds,
      );
      if (!userLimit.allowed) return tooManyRequests(userLimit.retryAfterSeconds);

      const ip = getClientIp(request);
      if (ip) {
        const networkLimit = await dependencies.rateLimit(
          "upload-intent-ip", ip, UPLOAD_POLICY_V1.networkCreateLimit, UPLOAD_POLICY_V1.rateLimitWindowSeconds,
        );
        if (!networkLimit.allowed) return tooManyRequests(networkLimit.retryAfterSeconds);
      }

      const idempotencyKey = request.headers.get("idempotency-key");
      if (!isValidIdempotencyKey(idempotencyKey)) {
        return NextResponse.json({ error: "A valid Idempotency-Key header is required." }, { status: 400, headers: PRIVATE_HEADERS });
      }

      let body: unknown;
      try { body = await request.json(); }
      catch { return NextResponse.json({ error: "The request body must be valid JSON." }, { status: 400, headers: PRIVATE_HEADERS }); }

      const parsed = createUploadIntentSchema.safeParse(body);
      if (!parsed.success) {
        const tooLarge = parsed.error.issues.some((issue) =>
          issue.code === "too_big" && issue.path[0] === "declaredBytes",
        );
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid upload metadata." },
          { status: tooLarge ? 413 : 400, headers: PRIVATE_HEADERS },
        );
      }

      const result = await dependencies.createUploadIntent(ownerUserId, parsed.data, idempotencyKey);
      if (!result.ok) {
        const responses = {
          account_not_found: { status: 401, error: "Please sign in again." },
          account_banned: { status: 403, error: "This account cannot create upload intents." },
          email_not_verified: { status: 403, error: "Verify your email before creating an upload intent." },
          channel_not_found: { status: 404, error: "An eligible creator channel was not found." },
          channel_inactive: { status: 403, error: "This channel cannot create upload intents." },
          video_not_found: { status: 404, error: "An eligible private draft video was not found." },
          video_intent_exists: { status: 409, error: "This draft already has an active upload reservation. Refresh Studio to view it." },
          idempotency_conflict: { status: 409, error: "This Idempotency-Key was already used with different metadata." },
          quota_exceeded: { status: 429, error: "The upload byte quota has been reached." },
          active_intents_limit: { status: 429, error: "The maximum number of unfinished upload intents has been reached." },
          capacity_race: { status: 409, error: "Upload capacity changed during this request. Retry with the same Idempotency-Key." },
          internal_error: { status: 500, error: "Unable to create the upload intent right now." },
        } as const;
        const response = responses[result.reason];
        return NextResponse.json({ error: response.error }, { status: response.status, headers: PRIVATE_HEADERS });
      }

      const intent = result.intent;
      return NextResponse.json({
        message: result.created ? "Upload intent reserved." : "Existing upload intent returned.",
        uploadIntent: {
          id: intent.id,
          videoId: intent.videoId,
          declaredBytes: intent.declaredBytes.toString(),
          declaredMimeType: intent.declaredMimeType,
          displayFilename: intent.displayFilename,
          policyVersion: intent.policyVersion,
          state: intent.state,
          expectedPartCount: intent.expectedPartCount,
          expiresAt: intent.expiresAt.toISOString(),
          createdAt: intent.createdAt.toISOString(),
        },
      }, { status: result.created ? 201 : 200, headers: PRIVATE_HEADERS });
    } catch (error) {
      logSafeError("Upload intent creation request failed", error);
      return NextResponse.json({ error: "Unable to create the upload intent right now." }, { status: 500, headers: PRIVATE_HEADERS });
    }
  };
}

export const defaultUploadIntentRateLimit = consumeRateLimit;
