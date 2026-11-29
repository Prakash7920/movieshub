import { z } from "zod";
import { UPLOAD_POLICY_V1 } from "@/lib/uploads/upload-policy";

const displayFilenameSchema = z.string()
  .min(1)
  .max(255)
  .transform((value) => value.normalize("NFKC").replace(/\\s+/g, " ").trim())
  .refine((value) => value.length > 0 && [...value].length <= 255, "Filename must be between 1 and 255 characters.")
  .refine((value) => !/[\\/\\\\\\u0000-\\u001f\\u007f]/u.test(value) && value !== "." && value !== "..", "Filename must not contain path separators or control characters.");

export const createUploadIntentSchema = z.object({
  videoId: z.string().cuid(),
  declaredBytes: z.number().int().positive().max(UPLOAD_POLICY_V1.maxSourceBytes),
  declaredMimeType: z.enum(["video/mp4", "video/quicktime"]),
  displayFilename: displayFilenameSchema,
}).strict();

export type CreateUploadIntentInput = z.infer<typeof createUploadIntentSchema>;

export function isValidIdempotencyKey(value: string | null): value is string {
  return typeof value === "string" && value.length >= 16 && value.length <= 128 &&
    /^[A-Za-z0-9._~-]+$/.test(value);
}
