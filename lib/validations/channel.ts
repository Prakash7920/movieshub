import { z } from "zod";

export const RESERVED_CHANNEL_HANDLES = new Set([
  "about", "account", "admin", "administrator", "api", "auth", "channels",
  "comments", "contact", "creator-studio", "dashboard", "explore", "following",
  "help", "history", "home", "legal", "login", "logout", "nexafilm",
  "notifications", "privacy", "profile", "register", "search", "security",
  "settings", "shorts", "sign-in", "sign-up", "studio", "support", "terms",
  "upload", "video", "videos", "watch-later",
  "nexa-sample-studio", "the-maker-desk", "room-tone", "curious-everyday",
  "miles-and-moments", "pixel-camp",
]);

export const channelHandleSchema = z.string()
  .trim()
  .toLowerCase()
  .min(3, "Channel handle must be at least 3 characters.")
  .max(48, "Channel handle must be 48 characters or fewer.")
  .regex(/^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9]))*[a-z0-9]$/, "Use lowercase letters, numbers and single hyphens only.")
  .refine((value) => !RESERVED_CHANNEL_HANDLES.has(value), "This channel handle is reserved.");

export const createChannelSchema = z.object({
  name: z.string().trim().min(2, "Channel name must be at least 2 characters.").max(100, "Channel name must be 100 characters or fewer."),
  handle: channelHandleSchema,
  description: z.string().trim().max(2000, "Description must be 2,000 characters or fewer.").optional().transform((value) => value || null),
}).strict();

export type CreateChannelInput = z.infer<typeof createChannelSchema>;
