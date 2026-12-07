import {
  authorizePlayback,
} from "./playback-authorization";
import {
  toPlaybackVersionBinding,
  type PlaybackContextResolution,
  type ResolvePlaybackContextInput,
} from "./playback-context-resolver";
import type {
  IssuedPlaybackGrant,
  PlaybackDeliveryAdapter,
} from "./playback-delivery-adapter";

export type PlaybackGrantServiceFailureCode =
  | "INVALID_INPUT"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "PLAYBACK_DENIED"
  | "VERSION_BINDING_INVALID"
  | "CONTEXT_UNAVAILABLE"
  | "DELIVERY_UNAVAILABLE";

export type PlaybackGrantServiceResult =
  | Readonly<{
      ok: true;
      /** Server-only grant reference; never serialize this service result to a browser. */
      grant: IssuedPlaybackGrant;
    }>
  | Readonly<{
      ok: false;
      code: PlaybackGrantServiceFailureCode;
      retryAfterSeconds?: number;
    }>;

type ResolveContext = (
  input: ResolvePlaybackContextInput,
) => Promise<PlaybackContextResolution>;

type Dependencies = Readonly<{
  resolveContext: ResolveContext;
  delivery: PlaybackDeliveryAdapter;
}>;

function validInput(input: ResolvePlaybackContextInput): boolean {
  if (
    !input ||
    typeof input.videoId !== "string" ||
    input.videoId.length < 1 ||
    input.videoId.length > 128 ||
    input.videoId !== input.videoId.trim()
  ) {
    return false;
  }

  if (
    input.unlistedShareSecret !== undefined &&
    (typeof input.unlistedShareSecret !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.unlistedShareSecret))
  ) {
    return false;
  }

  if (
    input.rateLimitIdentifier !== undefined &&
    (typeof input.rateLimitIdentifier !== "string" ||
      input.rateLimitIdentifier.trim().length === 0 ||
      input.rateLimitIdentifier.length > 200)
  ) {
    return false;
  }

  if (input.unlistedShareSecret !== undefined && input.rateLimitIdentifier === undefined) {
    return false;
  }

  return true;
}

function mapResolutionFailure(
  resolution: Extract<PlaybackContextResolution, { ok: false }>,
): PlaybackGrantServiceResult {
  if (resolution.code === "RATE_LIMITED") {
    return {
      ok: false,
      code: "RATE_LIMITED",
      retryAfterSeconds: resolution.retryAfterSeconds,
    };
  }
  if (resolution.code === "UNAUTHORIZED") {
    return { ok: false, code: "UNAUTHORIZED" };
  }
  if (resolution.code === "INVALID_INPUT") {
    return { ok: false, code: "INVALID_INPUT" };
  }
  if (resolution.code === "VIDEO_NOT_FOUND" || resolution.code === "INVALID_SHARE_CREDENTIAL") {
    return { ok: false, code: "PLAYBACK_DENIED" };
  }
  return { ok: false, code: "CONTEXT_UNAVAILABLE" };
}

/**
 * Server-only orchestration. It joins the trusted Prisma resolver, immutable
 * source/rendition conversion, policy evaluator and injected delivery adapter.
 *
 * The adapter is deliberately injectable: production has no configured adapter.
 * The existing test adapter is fake-only and must never be wired to a route.
 */
export function createPlaybackGrantService(dependencies: Dependencies) {
  return async function requestPlaybackGrant(
    input: ResolvePlaybackContextInput,
  ): Promise<PlaybackGrantServiceResult> {
    if (!validInput(input)) return { ok: false, code: "INVALID_INPUT" };

    let resolution: PlaybackContextResolution;
    try {
      resolution = await dependencies.resolveContext(input);
    } catch {
      return { ok: false, code: "CONTEXT_UNAVAILABLE" };
    }

    if (!resolution.ok) return mapResolutionFailure(resolution);

    const versionBinding = toPlaybackVersionBinding(resolution);
    if (!versionBinding) {
      return { ok: false, code: "VERSION_BINDING_INVALID" };
    }

    const authorized = await authorizePlayback(
      resolution.context,
      dependencies.delivery,
      versionBinding,
    );

    if (!authorized.ok) {
      if (authorized.code === "VERSION_BINDING_INVALID") {
        return { ok: false, code: "VERSION_BINDING_INVALID" };
      }
      if (authorized.code === "DELIVERY_UNAVAILABLE") {
        return { ok: false, code: "DELIVERY_UNAVAILABLE" };
      }
      return { ok: false, code: "PLAYBACK_DENIED" };
    }

    // Return only the opaque server-side adapter receipt. No context, source or
    // rendition IDs/keys/digests, share credential metadata or media URL escapes.
    return {
      ok: true,
      grant: {
        opaqueGrantReference: authorized.grant.opaqueGrantReference,
        expiresAt: new Date(authorized.grant.expiresAt),
        adapterKind: authorized.grant.adapterKind,
      },
    };
  };
}
