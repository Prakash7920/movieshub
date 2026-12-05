import { NextResponse } from "next/server";
import { hasValidJsonContentType, isSameOriginRequest } from "@/lib/security/request-guards";
import { logSafeError } from "@/lib/security/safe-log";
import { updateChannelProfileSchema } from "@/lib/validations/channel-profile";
import type { PublicChannelProfile, UpdateChannelProfileResult } from "@/lib/channels/channel-profile";

type ChannelSession = { user?: { id?: string } } | null;
type RouteContext = { params: Promise<{ handle: string }> };
const PRIVATE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };
const PUBLIC_HEADERS = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

export function makeGetPublicChannelHandler(getProfile: (handle: string) => Promise<PublicChannelProfile | null>) {
  return async function GET(_request: Request, context: RouteContext): Promise<NextResponse> {
    try {
      const { handle } = await context.params;
      const profile = await getProfile(handle);
      if (!profile) return NextResponse.json({ error: "Channel not found." }, { status: 404, headers: PUBLIC_HEADERS });
      return NextResponse.json({ channel: profile }, { headers: PUBLIC_HEADERS });
    } catch (error) {
      logSafeError("Public channel lookup failed", error);
      return NextResponse.json({ error: "Unable to load this channel right now." }, { status: 500, headers: PRIVATE_HEADERS });
    }
  };
}

export function makeUpdateChannelProfileHandler(dependencies: {
  getSession: () => Promise<ChannelSession>;
  updateProfile: (userId: string, handle: string, input: ReturnType<typeof updateChannelProfileSchema.parse>) => Promise<UpdateChannelProfileResult>;
}) {
  return async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: PRIVATE_HEADERS });
    }
    if (!(await hasValidJsonContentType(request))) {
      return NextResponse.json({ error: "A valid JSON request is required." }, { status: 415, headers: PRIVATE_HEADERS });
    }

    try {
      const session = await dependencies.getSession();
      const userId = session?.user?.id;
      if (!userId) return NextResponse.json({ error: "Please sign in to edit this channel." }, { status: 401, headers: PRIVATE_HEADERS });

      let body: unknown;
      try { body = await request.json(); }
      catch { return NextResponse.json({ error: "The request body must be valid JSON." }, { status: 400, headers: PRIVATE_HEADERS }); }

      const parsed = updateChannelProfileSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid channel profile." }, { status: 400, headers: PRIVATE_HEADERS });
      }

      const { handle } = await context.params;
      const result = await dependencies.updateProfile(userId, handle, parsed.data);
      if (!result.ok) {
        const responses = {
          account_not_found: { status: 404, error: "Account not found." },
          account_banned: { status: 403, error: "This account cannot edit a channel." },
          email_not_verified: { status: 403, error: "Verify your email before editing a channel." },
          channel_not_found: { status: 404, error: "Channel not found." },
          not_owner: { status: 403, error: "Only the channel owner can edit this profile." },
          internal_error: { status: 500, error: "Unable to update the channel right now." },
        } as const;
        const response = responses[result.reason];
        return NextResponse.json({ error: response.error }, { status: response.status, headers: PRIVATE_HEADERS });
      }

      return NextResponse.json({ message: "Channel profile updated.", channel: result.channel }, { headers: PRIVATE_HEADERS });
    } catch (error) {
      logSafeError("Channel profile update failed", error);
      return NextResponse.json({ error: "Unable to update the channel right now." }, { status: 500, headers: PRIVATE_HEADERS });
    }
  };
}
