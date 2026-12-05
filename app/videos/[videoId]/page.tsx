import { notFound } from "next/navigation";
import { getDemoVideoById } from "@/lib/demo-discovery";
import { VideoDetail } from "@/components/home/video-detail";

export default async function VideoPage({ params }: { params: Promise<{ videoId: string }> }) {
  const { videoId } = await params;
  const video = getDemoVideoById(videoId);
  if (!video) notFound();

  return <VideoDetail video={video} />;
}
