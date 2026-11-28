import { VideoFeed } from "@/components/home/video-feed";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const params = await searchParams;
  return <VideoFeed initialQuery={params.q ?? ""} />;
}
