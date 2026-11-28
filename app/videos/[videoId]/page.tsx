import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Play } from "lucide-react";
import { demoVideos } from "@/lib/demo-videos";

export default async function VideoPage({ params }: { params: Promise<{ videoId: string }> }) {
  const { videoId } = await params;
  const video = demoVideos.find((item) => item.id === videoId);
  if (!video) notFound();

  return (
    <div className="video-detail">
      <Link href="/" className="placeholder-link"><ArrowLeft size={16} /> Back to discovery</Link>
      <div className="video-player-placeholder">
        <div className="video-player-placeholder-inner">
          <Play size={30} color="#c5f36b" />
          <strong>Playback is not connected yet</strong>
          <span>This is a sample card. No video is being streamed.</span>
        </div>
      </div>
      <h1>{video.title}</h1>
      <p>{video.creator} · {video.views} sample views · {video.publishedLabel}</p>
      <p>{video.description}</p>
      <div className="sample-notice"><span /> SAMPLE PREVIEW · DEMO CONTENT ONLY</div>
    </div>
  );
}
