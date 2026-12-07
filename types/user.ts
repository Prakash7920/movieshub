export type ChannelSummary = { id: string; handle: string; name: string; avatarUrl?: string };

export type VideoSummary = {
  id: string;
  title: string;
  description: string;
  channel: ChannelSummary;
  durationSeconds?: number;
  publishedAt?: string;
  visibility: "PUBLIC" | "UNLISTED" | "PRIVATE";
  format: "STANDARD" | "SHORT";
};

export type UserProfile = {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  languagePreference: "en" | "ta";
};
