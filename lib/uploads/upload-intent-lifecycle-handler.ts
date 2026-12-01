import { NextResponse } from "next/server";
import { type UploadIntentLifecycleResult } from "@/lib/uploads/upload-intent-lifecycle";
import { type RateLimitResult } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/security/request-guards";
import { logSafeError } from "@/lib/security/safe-log";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };
type UploadSession = { user?: { id?: string } } | null;
type RouteContext = { params: Promise<{ id: string }> };
type LifecycleHandlerDependencies = {
  getSession: () => Promise<UploadSession>;
  getStatus: (ownerUserId: string, intentId: string) => Promise<UploadIntentLifecycleResult>;
  cancel: (ownerUserId: string, intentId: string) => Promise<UploadIntentLifecycleResult>;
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

function safeIntentProjection(intent: Extract<UploadIntentLifecycleResult, { ok: true }>["intent"]) {
  return {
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
    updatedAt: intent.updatedAt.toISOString(),
    cancelledAt: intent.cancelledAt?.toISOString() ?? null,
  };
}

function mapLifecycleError(result: Extract<UploadIntentLifecycleResult, { ok: false }>): NextResponse {
  const responses = {
    account_not_found: { status: 401, error: "Please sign in again." },
    account_banned: { status: 403, error: "This account cannot access upload intents." },
    email_not_verified: { status: 403, error: "Verify your email before accessing upload intents." },
    channel_not_found: { status: 404, error: "Upload intent not found." },
    channel_inactive: { status: 403, error: "This channel cannot access upload intents." },
    intent_not_found: { status: 404, error: "Upload intent not found." },
    not_cancellable: { status: 409, error: "This upload intent can no longer be cancelled." },
    internal_error: { status: 500, error: "Unable to update the upload intent right now." },
  } as const;
  const response = responses[result.reason];
  return NextResponse.json({ error: response.error }, { status: response.status, headers: PRIVATE_HEADERS });
}

async function authorizeAndRateLimit(
  request: Request,
  dependencies: LifecycleHandlerDependencies,
  operation: "status" | "cancel",
): Promise<{ ownerUserId: string } | { response: NextResponse }> {
  const session = await dependencies.getSession();
  const ownerUserId = session?.user?.id;
  if (!ownerUserId) {
    return { response: NextResponse.json({ error: "Please sign in to access upload intents." }, { status: 401, headers: PRIVATE_HEADERS }) };
  }

  const limit = operation === "status" ? 120 : 20;
  const userRate = await dependencies.rateLimit(
    `upload-intent-${operation}-user`, ownerUserId, limit, 15 * 60,
  );
  if (!userRate.allowed) return { response: tooManyRequests(userRate.retryAfterSeconds) };

  const ip = getClientIp(request);
  if (ip) {
    const networkRate = await dependencies.rateLimit(
      `upload-intent-${operation}-ip`, ip, operation === "status" ? 300 : 60, 15 * 60,
    );
    if (!networkRate.allowed) return { response: tooManyRequests(networkRate.retryAfterSeconds) };
  }
  return { ownerUserId };
}

export function makeUploadIntentLifecycleHandlers(dependencies: LifecycleHandlerDependencies) {
  return {
    GET: async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
      try {
        const authorized = await authorizeAndRateLimit(_request, dependencies, "status");
        if ("response" in authorized) return authorized.response;

        const { id } = await context.params;
        if (!/^[a-z0-9]{20,40}$/i.test(id)) {
          return NextResponse.json({ error: "Upload intent not found." }, { status: 404, headers: PRIVATE_HEADERS });
        }
        const result = await dependencies.getStatus(authorized.ownerUserId, id);
        if (!result.ok) return mapLifecycleError(result);

        return NextResponse.json({
          message: result.changed ? "Expired upload intent and released its reservation." : "Upload intent status loaded.",
          uploadIntent: safeIntentProjection(result.intent),
        }, { headers: PRIVATE_HEADERS });
      } catch (error) {
        logSafeError("Upload intent status request failed", error);
        return NextResponse.json({ error: "Unable to load the upload intent right now." }, { status: 500, headers: PRIVATE_HEADERS });
      }
    },

    DELETE: async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
      if (!isSameOriginRequest(request)) {
        return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: PRIVATE_HEADERS });
      }
      try {
        const authorized = await authorizeAndRateLimit(request, dependencies, "cancel");
        if ("response" in authorized) return authorized.response;

        const { id } = await context.params;
        if (!/^[a-z0-9]{20,40}$/i.test(id)) {
          return NextResponse.json({ error: "Upload intent not found." }, { status: 404, headers: PRIVATE_HEADERS });
        }
        const result = await dependencies.cancel(authorized.ownerUserId, id);
        if (!result.ok) return mapLifecycleError(result);

        const state = result.intent.state;
        const message = result.changed
          ? state === "CANCELLED"
            ? "Upload intent cancelled and quota reservation released."
            : "Upload intent expired and quota reservation released."
          : "Upload intent is already terminal or could not be changed.";
        return NextResponse.json({
          message,
          changed: result.changed,
          uploadIntent: safeIntentProjection(result.intent),
        }, { headers: PRIVATE_HEADERS });
      } catch (error) {
        logSafeError("Upload intent cancellation request failed", error);
        return NextResponse.json({ error: "Unable to cancel the upload intent right now." }, { status: 500, headers: PRIVATE_HEADERS });
      }
    },
  };
}
