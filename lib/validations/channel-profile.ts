import { z } from "zod";

export const updateChannelProfileSchema = z.object({
  name: z.string().trim().min(2, "Channel name must be at least 2 characters.").max(100, "Channel name must be 100 characters or fewer.").optional(),
  description: z.string().trim().max(2000, "Description must be 2,000 characters or fewer.").nullable().optional()
    .transform((value) => value === "" ? null : value),
}).strict().refine(
  (value) => value.name !== undefined || value.description !== undefined,
  "Provide a channel name or description to update.",
);

export type UpdateChannelProfileInput = z.infer<typeof updateChannelProfileSchema>;
