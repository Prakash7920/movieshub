import { z } from "zod";

export const createDraftVideoSchema = z.object({
  title: z.string()
    .trim()
    .min(2, "Video title must be at least 2 characters.")
    .max(120, "Video title must be 120 characters or fewer."),
  description: z.string()
    .trim()
    .max(5000, "Description must be 5,000 characters or fewer.")
    .default(""),
  format: z.enum(["STANDARD", "SHORT"]).default("STANDARD"),
  originalLanguage: z.string()
    .trim()
    .toLowerCase()
    .max(12)
    .regex(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/, "Use a valid language tag such as ta or en.")
    .default("ta"),
  category: z.string()
    .trim()
    .max(48, "Category must be 48 characters or fewer.")
    .optional()
    .transform((value) => value || null),
  tags: z.array(
    z.string().trim().min(1, "Tags cannot be empty.").max(30, "Each tag must be 30 characters or fewer."),
  ).max(10, "Use no more than 10 tags.")
    .default([])
    .transform((tags) => [...new Set(tags)]),
}).strict();

export type CreateDraftVideoInput = z.infer<typeof createDraftVideoSchema>;
