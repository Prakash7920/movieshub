"use client";

import Link from "next/link";
import { Play } from "lucide-react";
import type { DemoVideo } from "@/lib/demo-videos";

export function VideoCard({ video }: { video: DemoVideo }) {
  return (
    <article className="video-card">
      <Link
        href={`/videos/${video.id}`}
        className="video-thumb-link"
        {/* Keep the link name generated from its visible thumbnail content. */}
      >
        <span className="sr-only">Open sample video: {video.title}</span>
        <div className="video-thumb" style={{ background: video.gradient }}>
          <div className="thumb-glow" />
          <div className="thumb-orbit" />
          <div className="thumb-brand">{video.artLabel}</div>
          <span className="thumb-play"><Play size={17} fill="currentColor" /></span>
          <span className="thumb-duration">{video.duration}</span>
          <span className="thumb-sample">SAMPLE</span>
        </div>
      </Link>
      <div className="video-card-meta">
        <Link
          href={`/channels/${video.creatorHandle}`}
          className="creator-avatar"
          style={{ background: video.avatarGradient }}
          aria-label={`Open sample channel: ${video.creatorInitials}, ${video.creator}`}
        >
          {video.creatorInitials}
        </Link>
        <div className="video-card-copy">
          <h3><Link href={`/videos/${video.id}`}>{video.title}</Link></h3>
          <p><Link className="creator-name" href={`/channels/${video.creatorHandle}`}>{video.creator}</Link></p>
          <p>{video.views} sample views <span aria-hidden="true">·</span> {video.publishedLabel}</p>
        </div>
        <span className="video-more" aria-hidden="true">•••</span>
      </div>
    </article>
  );
}
