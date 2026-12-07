import { NextResponse } from "next/server";
import {
  createDraftVideoForUser,
  type CreateDraftVideoResult,
} from "@/lib/videos/create-draft-video";
import { consumeRateLimit, type RateLimitResult } from "@/lib/security/rate-limit";
import { hasValidJsonContentType, isSameOriginRequest } from "@/lib/security/request-guards";
import { logSafeError } from "@/lib/security/safe-log";
import { createDraftVideoSchema } from "@/lib/validations/draft-video";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

type DraftVideoSession = { user?: { id?: string } } | null;
type HandlerDependencies = {
  getSession: () => Promise<DraftVideoSession>;
  createDraftVideo: (
    ownerUserId: string,
    input: ReturnType<typeof createDraftVideoSchema.parse>,
  ) => Promise<CreateDraftVideoResult>;
  rateLimit: (
    scope: string,
    identifier: string,
    limit: number,
    windowSeconds: number,
  ) => Promise<RateLimitResult>;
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
    { error: "Too many draft-video requests. Please retry later." },
    { status: 429, headers: { ...PRIVATE_HEADERS, "Retry-After": String(retryAfterSeconds) } },
  );
}

export function makeCreateDraftVideoHandler(dependencies: HandlerDependencies) {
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
        return NextResponse.json({ error: "Please sign in to create a draft video." }, { status: 401, headers: PRIVATE_HEADERS });
      }

      const userLimit = await dependencies.rateLimit("studio-draft-video-user", ownerUserId, 10, 15 * 60);
      if (!userLimit.allowed) return tooManyRequests(userLimit.retryAfterSeconds);

      const ip = getClientIp(request);
      if (ip) {
        const networkLimit = await dependencies.rateLimit("studio-draft-video-ip", ip, 30, 15 * 60);
        if (!networkLimit.allowed) return tooManyRequests(networkLimit.retryAfterSeconds);
      }

      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return NextResponse.json({ error: "The request body must be valid JSON." }, { status: 400, headers: PRIVATE_HEADERS });
      }

      const parsed = createDraftVideoSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid draft-video details." },
          { status: 400, headers: PRIVATE_HEADERS },
        );
      }

      const result = await dependencies.createDraftVideo(ownerUserId, parsed.data);
      if (!result.ok) {
        const responses = {
          account_not_found: { status: 401, error: "Please sign in again." },
          account_banned: { status: 403, error: "This account cannot create draft videos." },
          email_not_verified: { status: 403, error: "Verify your email before creating a draft video." },
          channel_not_found: { status: 404, error: "Create a creator channel before adding a draft video." },
          channel_inactive: { status: 403, error: "This channel cannot create draft videos." },
          internal_error: { status: 500, error: "Unable to create the draft video right now." },
        } as const;
        const response = responses[result.reason];
        return NextResponse.json({ error: response.error }, { status: response.status, headers: PRIVATE_HEADERS });
      }

      const video = result.video;
      return NextResponse.json({
        message: "Private draft video created.",
        video: {
          id: video.id,
          title: video.title,
          description: video.description,
          visibility: video.visibility,
          status: video.status,
          format: video.format,
          originalLanguage: video.originalLanguage,
          category: video.category,
          tags: video.tags,
          createdAt: video.createdAt.toISOString(),
          updatedAt: video.updatedAt.toISOString(),
        },
      }, { status: 201, headers: PRIVATE_HEADERS });
    } catch (error) {
      logSafeError("Draft video creation request failed", error);
      return NextResponse.json({ error: "Unable to create the draft video right now." }, { status: 500, headers: PRIVATE_HEADERS });
    }
  };
}
