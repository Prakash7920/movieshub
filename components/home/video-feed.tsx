"use client";

import { useMemo, useState } from "react";
import { Clock3, Sparkles } from "lucide-react";
import { VideoCard } from "@/components/home/video-card";
import { useLanguage } from "@/components/providers/language-provider";
import { videoCategories } from "@/lib/demo-videos";
import { searchDemoVideos } from "@/lib/demo-discovery";

const categoryTranslationKeys: Record<string, keyof ReturnType<typeof useLanguage>["t"]> = {
  "For you": "categoryForYou",
  Tamil: "categoryTamil",
  Technology: "categoryTechnology",
  Music: "categoryMusic",
  Learning: "categoryLearning",
  Travel: "categoryTravel",
  Gaming: "categoryGaming",
  Shorts: "categoryShorts",
};

export function VideoFeed({ initialQuery = "" }: { initialQuery?: string }) {
  const { t } = useLanguage();
  const [activeCategory, setActiveCategory] = useState("For you");
  const [query, setQuery] = useState(initialQuery);

  const filteredVideos = useMemo(
    () => searchDemoVideos(query, activeCategory),
    [activeCategory, query],
  );

  return (
    <div className="feed-page">
      {initialQuery.trim() ? (
        <section className="discovery-heading" aria-labelledby="discovery-heading">
          <div>
            <span className="section-kicker">{t.searchResults}</span>
            <h1 id="discovery-heading">“{initialQuery}”</h1>
            <p>{t.searchPreviewHint}</p>
          </div>
          <span className="feed-count">{filteredVideos.length.toString().padStart(2, "0")} {t.sampleCount}</span>
        </section>
      ) : (
        <section className="feed-welcome" aria-labelledby="feed-welcome-title">
          <div className="feed-welcome-copy">
            <div className="eyebrow"><Sparkles size={14} aria-hidden="true" /> {t.discoverSomethingNew}</div>
            <h1 id="feed-welcome-title">{t.heroTitle}<br /><span>{t.heroSubtitle}</span></h1>
            <p>{t.heroDescription}</p>
          </div>
          <div className="feed-welcome-side" aria-hidden="true">
            <span className="welcome-index">NF / 001</span>
            <span className="welcome-orbit welcome-orbit-one" />
            <span className="welcome-orbit welcome-orbit-two" />
            <span className="welcome-core">N</span>
            <span className="welcome-caption">WATCH · CREATE · CONNECT</span>
          </div>
        </section>
      )}

      <div className="feed-mobile-search">
        <label htmlFor="mobile-video-search">{t.searchPlaceholder}</label>
        <input
          id="mobile-video-search"
          name="q"
          type="search"
          placeholder={t.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <section className="feed-control" aria-label={t.videoDiscoveryControls}>
        <div className="category-scroller" role="group" aria-label={t.filterVideosByTopic}>
          {videoCategories.map((category) => {
            const key = categoryTranslationKeys[category];
            return (
              <button
                key={category}
                type="button"
                onClick={() => setActiveCategory(category)}
                aria-pressed={activeCategory === category}
                className={activeCategory === category ? "category-chip category-chip-active" : "category-chip"}
              >
                {key ? t[key] : category}
              </button>
            );
          })}
        </div>
      </section>

      {!initialQuery.trim() && (
        <div className="feed-section-heading">
          <div>
            <span className="section-kicker">{t.communityFeed}</span>
            <h2>{t.pickedForYou}</h2>
          </div>
          <span className="feed-count">{filteredVideos.length.toString().padStart(2, "0")} {t.sampleCount}</span>
        </div>
      )}

      <div className="sample-notice"><span aria-hidden="true" /> {t.samplePreviewNotice}</div>

      {filteredVideos.length ? (
        <div className="video-grid" aria-live="polite">
          {filteredVideos.map((video) => <VideoCard key={video.id} video={video} />)}
        </div>
      ) : (
        <div className="feed-empty" role="status">
          <div className="empty-clock"><Clock3 size={24} aria-hidden="true" /></div>
          <h2>{t.noSampleVideos}</h2>
          <p>{t.tryAnotherSearch}</p>
          <button type="button" onClick={() => { setQuery(""); setActiveCategory("For you"); }}>{t.clearFilters}</button>
        </div>
      )}
    </div>
  );
}
