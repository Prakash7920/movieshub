"use client";

import { VideoCard } from "@/components/home/video-card";
import { useLanguage } from "@/components/providers/language-provider";
import type { DemoChannel } from "@/lib/demo-discovery";

export function ChannelPage({ channel }: { channel: DemoChannel }) {
  const { t } = useLanguage();

  return (
    <div className="channel-page">
      <div className="channel-banner" style={{ background: channel.bannerGradient }} aria-hidden="true">
        <span className="channel-banner-mark">N</span>
        <span className="channel-banner-caption">NEXAFILM / CREATOR CHANNEL</span>
      </div>

      <section className="channel-profile" aria-labelledby="channel-title">
        <div className="channel-avatar" style={{ background: channel.avatarGradient }} aria-hidden="true">
          {channel.initials}
        </div>
        <div className="channel-profile-copy">
          <span className="channel-demo-label">{t.sampleChannel}</span>
          <h1 id="channel-title">{channel.name}</h1>
          <p className="channel-handle">@{channel.handle} <span aria-hidden="true">·</span> {channel.category}</p>
          <p className="channel-description">{channel.description}</p>
        </div>
      </section>

      <div className="channel-tabs" aria-label={t.channelSections}>
        <span aria-current="page">{t.channelVideos}</span>
      </div>

      <div className="feed-section-heading channel-videos-heading">
        <div>
          <span className="section-kicker">{t.sampleChannel}</span>
          <h2>{t.channelVideos}</h2>
        </div>
        <span className="feed-count">{channel.videos.length.toString().padStart(2, "0")} {t.sampleCount}</span>
      </div>

      <div className="sample-notice"><span aria-hidden="true" /> {t.channelSampleNotice}</div>

      {channel.videos.length ? (
        <div className="video-grid">
          {channel.videos.map((video) => <VideoCard key={video.id} video={video} />)}
        </div>
      ) : (
        <div className="feed-empty" role="status">
          <h2>{t.noChannelVideos}</h2>
          <p>{t.channelEmptyDescription}</p>
        </div>
      )}
    </div>
  );
}
