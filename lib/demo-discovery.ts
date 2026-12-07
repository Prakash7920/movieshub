import { demoVideos, type DemoVideo } from "@/lib/demo-videos";

export type DemoChannel = {
  handle: string;
  name: string;
  initials: string;
  category: string;
  description: string;
  avatarGradient: string;
  bannerGradient: string;
  videos: DemoVideo[];
};

const channelProfiles = [
  {
    handle: "nexa-sample-studio",
    name: "NexaFilm Sample Studio",
    initials: "NS",
    category: "Tamil stories",
    description: "A sample channel sharing city stories, everyday moments and creative perspectives.",
    avatarGradient: "linear-gradient(135deg,#28586a,#9ac1bd)",
    bannerGradient: "linear-gradient(115deg,#18313b 0%,#456c70 55%,#b58f63 100%)",
  },
  {
    handle: "the-maker-desk",
    name: "The Maker Desk · Sample",
    initials: "MD",
    category: "Technology",
    description: "A sample creator space for practical builds, experiments and approachable technology.",
    avatarGradient: "linear-gradient(135deg,#4b4b91,#aaa2e8)",
    bannerGradient: "linear-gradient(115deg,#25274a 0%,#5d6095 58%,#c18a68 100%)",
  },
  {
    handle: "room-tone",
    name: "Room Tone · Sample",
    initials: "RT",
    category: "Music",
    description: "A sample music channel exploring sound, atmosphere and intimate studio sessions.",
    avatarGradient: "linear-gradient(135deg,#6e3e70,#d998bb)",
    bannerGradient: "linear-gradient(115deg,#38253c 0%,#81536f 58%,#c58f78 100%)",
  },
  {
    handle: "curious-everyday",
    name: "Curious Everyday · Sample",
    initials: "CE",
    category: "Learning",
    description: "A sample learning channel built around clear explanations and small discoveries.",
    avatarGradient: "linear-gradient(135deg,#2d7357,#a2d0a8)",
    bannerGradient: "linear-gradient(115deg,#203b32 0%,#56856c 58%,#c4b178 100%)",
  },
  {
    handle: "miles-and-moments",
    name: "Miles & Moments · Sample",
    initials: "MM",
    category: "Travel",
    description: "A sample travel channel about landscapes, local places and the people along the way.",
    avatarGradient: "linear-gradient(135deg,#356f64,#c0d49e)",
    bannerGradient: "linear-gradient(115deg,#1d3a3a 0%,#47786c 58%,#b8a675 100%)",
  },
  {
    handle: "pixel-camp",
    name: "Pixel Camp · Sample",
    initials: "PC",
    category: "Gaming",
    description: "A sample gaming channel concept with playful worlds, highlights and commentary.",
    avatarGradient: "linear-gradient(135deg,#51417e,#d38da8)",
    bannerGradient: "linear-gradient(115deg,#2b244c 0%,#72528f 58%,#c17b76 100%)",
  },
] as const;

export function getDemoVideoById(videoId: string): DemoVideo | null {
  return demoVideos.find((video) => video.id === videoId) ?? null;
}

export function getDemoChannelByHandle(handle: string): DemoChannel | null {
  const profile = channelProfiles.find((channel) => channel.handle === handle);
  if (!profile) return null;

  return {
    ...profile,
    videos: demoVideos.filter((video) => video.creatorHandle === profile.handle),
  };
}

export function getDemoChannelByCreator(creator: string): DemoChannel | null {
  const profile = channelProfiles.find((channel) => channel.name === creator);
  return profile ? getDemoChannelByHandle(profile.handle) : null;
}

export function searchDemoVideos(query: string, category = "For you"): DemoVideo[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return demoVideos.filter((video) => {
    const matchesCategory = category === "For you" || video.category === category;
    const matchesQuery = !normalizedQuery || [
      video.title,
      video.creator,
      video.category,
      video.description,
    ].some((value) => value.toLocaleLowerCase().includes(normalizedQuery));

    return matchesCategory && matchesQuery;
  });
}
