import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { getDemoVideoById } from "@/lib/demo-discovery";

export default async function VideoPage({ params }: { params: Promise<{ videoId: string }> }) {
  const { videoId } = await params;
  const video = getDemoVideoById(videoId);
  if (!video) notFound();

  return (
    <article className="video-detail">
      <nav className="video-detail-navigation" aria-label="Video navigation">
        <Link href="/" className="placeholder-link">
          <ArrowLeft size={16} aria-hidden="true" />
          Back to discovery
        </Link>
      </nav>

      <section className="video-player-placeholder" aria-labelledby="video-playback-title">
        <div className="video-player-placeholder-inner">
          <span className="video-playback-icon" aria-hidden="true">
            <Info size={25} />
          </span>
          <p className="video-playback-kicker">SAMPLE PREVIEW</p>
          <h2 id="video-playback-title">Playback is not available yet</h2>
          <p>No video is being streamed. This page contains sample-only content while playback is being built.</p>
          <p className="video-playback-status" role="status">Playback unavailable · Demo content only</p>
        </div>
      </section>

      <header className="video-detail-header">
        <p className="video-detail-eyebrow">SAMPLE VIDEO</p>
        <h1>{video.title}</h1>

        <div className="video-detail-creator">
          <span
            className="video-detail-creator-avatar"
            style={{ background: video.avatarGradient }}
            aria-hidden="true"
          >
            {video.creatorInitials}
          </span>
          <div className="video-detail-creator-copy">
            <span>Creator</span>
            <Link href={`/channels/${video.creatorHandle}`}>{video.creator}</Link>
          </div>
        </div>

        <dl className="video-detail-meta" aria-label="Sample video details">
          <div>
            <dt>Category</dt>
            <dd>{video.category}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{video.duration}</dd>
          </div>
          <div>
            <dt>Views</dt>
            <dd>{video.views} sample views</dd>
          </div>
          <div>
            <dt>Published</dt>
            <dd>{video.publishedLabel}</dd>
          </div>
        </dl>
      </header>

      <section className="video-detail-description" aria-labelledby="video-about-title">
        <h2 id="video-about-title">About this sample</h2>
        <p>{video.description}</p>
        <p className="sample-notice">
          <span aria-hidden="true" />
          SAMPLE PREVIEW · DEMO CONTENT ONLY
        </p>
      </section>
    </article>
  );
}
