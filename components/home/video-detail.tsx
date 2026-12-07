"use client";

import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { useLanguage } from "@/components/providers/language-provider";
import type { DemoVideo } from "@/lib/demo-videos";

export function VideoDetail({ video }: { video: DemoVideo }) {
  const { t } = useLanguage();
  const categoryLabels: Record<string, string> = {
    Tamil: t.categoryTamil,
    Technology: t.categoryTechnology,
    Music: t.categoryMusic,
    Learning: t.categoryLearning,
    Travel: t.categoryTravel,
    Gaming: t.categoryGaming,
    Shorts: t.categoryShorts,
  };
  const category = categoryLabels[video.category] ?? video.category;

  return (
    <article className="video-detail">
      <nav className="video-detail-navigation" aria-label={t.videoNavigation}>
        <Link href="/" className="placeholder-link">
          <ArrowLeft size={16} aria-hidden="true" />
          {t.backToDiscovery}
        </Link>
      </nav>

      <section className="video-player-placeholder" aria-labelledby="video-playback-title">
        <div className="video-player-placeholder-inner">
          <span className="video-playback-icon" aria-hidden="true">
            <Info size={25} />
          </span>
          <p className="video-playback-kicker">{t.samplePreviewLabel}</p>
          <h2 id="video-playback-title">{t.playbackUnavailableTitle}</h2>
          <p>{t.playbackUnavailableDescription}</p>
          <p className="video-playback-status" role="status">{t.playbackUnavailableStatus}</p>
        </div>
      </section>

      <header className="video-detail-header">
        <p className="video-detail-eyebrow">{t.sampleVideoLabel}</p>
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
            <span>{t.creatorLabel}</span>
            <Link href={`/channels/${video.creatorHandle}`}>{video.creator}</Link>
          </div>
        </div>

        <dl className="video-detail-meta" aria-label={t.videoDetailsLabel}>
          <div>
            <dt>{t.videoCategoryLabel}</dt>
            <dd>{category}</dd>
          </div>
          <div>
            <dt>{t.videoDurationLabel}</dt>
            <dd>{video.duration}</dd>
          </div>
          <div>
            <dt>{t.videoViewsLabel}</dt>
            <dd>{video.views} {t.sampleViewsSuffix}</dd>
          </div>
          <div>
            <dt>{t.videoPublishedLabel}</dt>
            <dd>{video.publishedLabel}</dd>
          </div>
        </dl>
      </header>

      <section className="video-detail-description" aria-labelledby="video-about-title">
        <h2 id="video-about-title">{t.aboutThisSample}</h2>
        <p>{video.description}</p>
        <p className="sample-notice">
          <span aria-hidden="true" />
          {t.samplePreviewDemoOnly}
        </p>
      </section>
    </article>
  );
}
