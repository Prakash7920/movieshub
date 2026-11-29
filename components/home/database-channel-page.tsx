"use client";

import type { PublicChannelProfile } from "@/lib/channels/channel-profile";
import { useLanguage } from "@/components/providers/language-provider";

function getInitials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "N";
}

export function DatabaseChannelPage({ channel }: { channel: PublicChannelProfile }) {
  const { language, t } = useLanguage();
  const dateLocale = language === "ta" ? "ta-IN" : "en-IN";
  const subscriberCount = new Intl.NumberFormat(dateLocale).format(channel._count.subscribers);

  return (
    <div className="channel-page">
      <div className="channel-banner" style={{ background: "linear-gradient(115deg, #1d303c 0%, #456b70 58%, #9b785f 100%)" }} aria-hidden="true">
        <span className="channel-banner-mark">N</span>
        <span className="channel-banner-caption">NEXAFILM / CREATOR CHANNEL</span>
      </div>

      <section className="channel-profile" aria-labelledby="channel-title">
        <div className="channel-avatar" style={{ background: "linear-gradient(135deg, #355d70, #9ab8b6)" }} aria-hidden="true">{getInitials(channel.name)}</div>
        <div className="channel-profile-copy">
          <span className="channel-demo-label">{t.publicChannel}</span>
          <h1 id="channel-title">{channel.name}</h1>
          <p className="channel-handle">@{channel.handle} <span aria-hidden="true">·</span> {subscriberCount} {t.channelSubscribers}</p>
          {channel.description ? <p className="channel-description">{channel.description}</p> : null}
        </div>
      </section>

      <div className="channel-tabs" aria-label={t.channelSections}>
        <span aria-current="page">{t.channelVideos}</span>
      </div>

      <div className="feed-section-heading channel-videos-heading">
        <div>
          <span className="section-kicker">{t.publicChannel}</span>
          <h2>{t.channelVideos}</h2>
        </div>
        <span className="feed-count">{t.publicVideoNotice}</span>
      </div>

      {channel.videos.length ? (
        <div className="video-grid">
          {channel.videos.map((video) => (
            <article key={video.id} className="video-card-copy rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <p className="mb-2 text-xs uppercase tracking-wide text-lime-200">{video.category ?? t.channelVideos}</p>
              <h3 className="text-base font-semibold text-white">{video.title}</h3>
              {video.description ? <p className="mt-2 line-clamp-3 text-sm leading-6 text-gray-400">{video.description}</p> : null}
              <p className="mt-3 text-xs text-gray-500">
                {video.publishedAt ? `${t.publishedLabel} · ${video.publishedAt.toLocaleDateString(dateLocale)}` : ""}
                {video.durationSeconds ? ` · ${Math.floor(video.durationSeconds / 60)}:${String(video.durationSeconds % 60).padStart(2, "0")}` : ""}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <div className="feed-empty" role="status">
          <h2>{t.noPublicVideos}</h2>
          <p>{t.publicVideoNotice}</p>
        </div>
      )}
    </div>
  );
}
