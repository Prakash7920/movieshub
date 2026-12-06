import type {
  IssuedPlaybackGrant,
  PlaybackDeliveryAdapter,
  PlaybackGrantRequest,
} from "../../lib/playback/playback-delivery-adapter";

export type FakePlaybackDeliveryAdapterOptions = Readonly<{
  shouldThrow?: boolean;
  opaqueGrantReference?: string;
  expiresAtOverride?: Date;
}>;

/** Test-only adapter. It never creates URLs, cookies, bearer tokens or media bytes. */
export class FakePlaybackDeliveryAdapter implements PlaybackDeliveryAdapter {
  readonly calls: PlaybackGrantRequest[] = [];

  constructor(private readonly options: FakePlaybackDeliveryAdapterOptions = {}) {}

  async issuePlaybackGrant(request: PlaybackGrantRequest): Promise<IssuedPlaybackGrant> {
    this.calls.push({
      ...request,
      sourceVersion: { ...request.sourceVersion },
      renditions: request.renditions.map((rendition) => ({ ...rendition })),
      scopes: [...request.scopes],
      expiresAt: new Date(request.expiresAt),
    });

    if (this.options.shouldThrow) {
      throw new Error("FAKE_DELIVERY_FAILURE");
    }

    return {
      opaqueGrantReference: this.options.opaqueGrantReference ?? `fake-playback-grant-${this.calls.length}`,
      expiresAt: this.options.expiresAtOverride ?? new Date(request.expiresAt),
      adapterKind: "fake",
    };
  }
}
