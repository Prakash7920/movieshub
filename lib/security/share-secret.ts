import { createHash } from "node:crypto";

/** Share secrets are reusable bearer credentials: exactly 256 bits encoded as lowercase hex. */
export function isWellFormedShareSecret(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

/** Persist and look up only this digest; never log or serialize the supplied secret. */
export function hashShareSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}
