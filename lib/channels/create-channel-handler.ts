import { NextResponse } from "next/server";
import { createChannelForUser, type CreateChannelResult } from "@/lib/channels/create-channel";
import { hasValidJsonContentType, isSameOriginRequest } from "@/lib/security/request-guards";
import { logSafeError } from "@/lib/security/safe-log";
import { createChannelSchema } from "@/lib/validations/channel";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };
type ChannelSession = { user?: { id?: string } } | null;
type HandlerDependencies = {
  getSession: () => Promise<ChannelSession>;
  createChannel: (ownerUserId: string, input: ReturnType<typeof createChannelSchema.parse>) => Promise<CreateChannelResult>;
};

export function makeCreateChannelHandler(dependencies: HandlerDependencies) {
  return async function POST(request: Request): Promise<NextResponse> {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers: PRIVATE_HEADERS });
    }
    if (!(await hasValidJsonContentType(request))) {
      return NextResponse.json({ error: "A valid JSON request is required." }, { status: 415, headers: PRIVATE_HEADERS });
    }

    try {
      const session = await dependencies.getSession();
      const ownerUserId = session?.user?.id;
      if (!ownerUserId) {
        return NextResponse.json({ error: "Please sign in to create a channel." }, { status: 401, headers: PRIVATE_HEADERS });
      }

      let body: unknown;
      try { body = await request.json(); }
      catch { return NextResponse.json({ error: "The request body must be valid JSON." }, { status: 400, headers: PRIVATE_HEADERS }); }

      const parsed = createChannelSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid channel details." }, { status: 400, headers: PRIVATE_HEADERS });
      }

      const result = await dependencies.createChannel(ownerUserId, parsed.data);
      if (!result.ok) {
        const responses = {
          account_not_found: { status: 404, error: "Account not found." },
          account_banned: { status: 403, error: "This account cannot create a channel." },
          email_not_verified: { status: 403, error: "Verify your email before creating a channel." },
          channel_exists: { status: 409, error: "This account already owns a channel." },
          handle_taken: { status: 409, error: "That channel handle is already in use." },
          internal_error: { status: 500, error: "Unable to create the channel right now." },
        } as const;
        const response = responses[result.reason];
        return NextResponse.json({ error: response.error }, { status: response.status, headers: PRIVATE_HEADERS });
      }

      return NextResponse.json({
        message: "Channel created.",
        channel: {
          id: result.channel.id,
          handle: result.channel.handle,
          name: result.channel.name,
          description: result.channel.description,
          status: result.channel.status,
          createdAt: result.channel.createdAt,
        },
      }, { status: 201, headers: PRIVATE_HEADERS });
    } catch (error) {
      logSafeError("Channel creation request failed", error);
      return NextResponse.json({ error: "Unable to create the channel right now." }, { status: 500, headers: PRIVATE_HEADERS });
    }
  };
}
