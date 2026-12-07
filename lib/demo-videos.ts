export type DemoVideo = {
  id: string;
  title: string;
  creator: string;
  creatorHandle: string;
  creatorInitials: string;
  views: string;
  publishedLabel: string;
  duration: string;
  category: string;
  description: string;
  artLabel: string;
  gradient: string;
  avatarGradient: string;
};

export const videoCategories = [
  "For you", "Tamil", "Technology", "Music", "Learning", "Travel", "Gaming", "Shorts",
];

export const demoVideos: DemoVideo[] = [
  {
    id: "sample-01",
    title: "A quiet morning in the heart of Chennai",
    creator: "NexaFilm Sample Studio",
    creatorHandle: "nexa-sample-studio",
    creatorInitials: "NS",
    views: "2.4K",
    publishedLabel: "2 days ago",
    duration: "08:42",
    category: "Tamil",
    description: "A sample creator story exploring the small moments that make a city feel alive.",
    artLabel: "CITY / STORIES",
    gradient: "linear-gradient(135deg,#203b49 0%,#577b80 48%,#d0a36c 100%)",
    avatarGradient: "linear-gradient(135deg,#28586a,#9ac1bd)",
  },
  {
    id: "sample-02",
    title: "Build a tiny website from a simple idea",
    creator: "The Maker Desk · Sample",
    creatorHandle: "the-maker-desk",
    creatorInitials: "MD",
    views: "8.1K",
    publishedLabel: "5 days ago",
    duration: "14:06",
    category: "Technology",
    description: "A sample walkthrough about turning a rough idea into a small working project.",
    artLabel: "MAKE / LEARN",
    gradient: "linear-gradient(135deg,#282d56 0%,#6868a8 52%,#e1a06e 100%)",
    avatarGradient: "linear-gradient(135deg,#4b4b91,#aaa2e8)",
  },
  {
    id: "sample-03",
    title: "The sound of rain, strings and a late evening",
    creator: "Room Tone · Sample",
    creatorHandle: "room-tone",
    creatorInitials: "RT",
    views: "15K",
    publishedLabel: "1 week ago",
    duration: "05:19",
    category: "Music",
    description: "A sample music-channel concept with an intimate, studio-session mood.",
    artLabel: "SOUND / SPACE",
    gradient: "linear-gradient(135deg,#3c273f 0%,#955e80 55%,#e0aa86 100%)",
    avatarGradient: "linear-gradient(135deg,#6e3e70,#d998bb)",
  },
  {
    id: "sample-04",
    title: "Learn one new thing in ten minutes",
    creator: "Curious Everyday · Sample",
    creatorHandle: "curious-everyday",
    creatorInitials: "CE",
    views: "980",
    publishedLabel: "1 day ago",
    duration: "09:58",
    category: "Learning",
    description: "A sample educational creator format focused on clear explanations.",
    artLabel: "IDEAS / DAILY",
    gradient: "linear-gradient(135deg,#21433a 0%,#5d9b79 52%,#e4c47f 100%)",
    avatarGradient: "linear-gradient(135deg,#2d7357,#a2d0a8)",
  },
  {
    id: "sample-05",
    title: "A slow route through the Western Ghats",
    creator: "Miles & Moments · Sample",
    creatorHandle: "miles-and-moments",
    creatorInitials: "MM",
    views: "6.7K",
    publishedLabel: "3 days ago",
    duration: "11:24",
    category: "Travel",
    description: "A sample travel film concept about landscapes, people and local details.",
    artLabel: "GO / EXPLORE",
    gradient: "linear-gradient(135deg,#1f4140 0%,#498475 48%,#c8b17a 100%)",
    avatarGradient: "linear-gradient(135deg,#356f64,#c0d49e)",
  },
  {
    id: "sample-06",
    title: "Small worlds, big adventures",
    creator: "Pixel Camp · Sample",
    creatorHandle: "pixel-camp",
    creatorInitials: "PC",
    views: "21K",
    publishedLabel: "6 days ago",
    duration: "12:37",
    category: "Gaming",
    description: "A sample gaming creator channel with commentary and highlights.",
    artLabel: "PLAY / CREATE",
    gradient: "linear-gradient(135deg,#2e2554 0%,#7859a2 55%,#db8a75 100%)",
    avatarGradient: "linear-gradient(135deg,#51417e,#d38da8)",
  },
];
