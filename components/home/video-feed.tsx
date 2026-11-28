"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Clock3, Play, Sparkles } from "lucide-react";
import { demoVideos, videoCategories, type DemoVideo } from "@/lib/demo-videos";

function VideoCard({ video }: { video: DemoVideo }) {
  return (
    <article className="video-card">
      <Link href={`/videos/${video.id}`} className="video-card-link" aria-label={`Open sample video: ${video.title}`}>
        <div className="video-thumb" style={{ background: video.gradient }}>
          <div className="thumb-glow" />
          <div className="thumb-orbit" />
          <div className="thumb-brand">{video.artLabel}</div>
          <span className="thumb-play"><Play size={17} fill="currentColor" /></span>
          <span className="thumb-duration">{video.duration}</span>
          <span className="thumb-sample">SAMPLE</span>
        </div>
        <div className="video-card-meta">
          <span className="creator-avatar" style={{ background: video.avatarGradient }}>{video.creatorInitials}</span>
          <div className="video-card-copy">
            <h3>{video.title}</h3>
            <p>{video.creator}</p>
            <p>{video.views} views <span>·</span> {video.publishedLabel}</p>
          </div>
          <span className="video-more" aria-hidden="true">•••</span>
        </div>
      </Link>
    </article>
  );
}

export function VideoFeed({ initialQuery = "" }: { initialQuery?: string }) {
  const [activeCategory, setActiveCategory] = useState("For you");
  const [query, setQuery] = useState(initialQuery);

  const filteredVideos = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return demoVideos.filter((video) => {
      const matchesCategory = activeCategory === "For you" || video.category === activeCategory;
      const matchesQuery = !normalizedQuery ||
        [video.title, video.creator, video.category, video.description].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesCategory && matchesQuery;
    });
  }, [activeCategory, query]);

  return (
    <div className="feed-page">
      <section className="feed-welcome">
        <div className="feed-welcome-copy">
          <div className="eyebrow"><Sparkles size={14} /> DISCOVER SOMETHING NEW</div>
          <h1>Good stories travel.<br /><span>Great creators make them.</span></h1>
          <p>Explore ideas, skills, culture and creativity from a growing community of video makers.</p>
        </div>
        <div className="feed-welcome-side">
          <span className="welcome-index">NF / 001</span>
          <span className="welcome-orbit welcome-orbit-one" />
          <span className="welcome-orbit welcome-orbit-two" />
          <span className="welcome-core">N</span>
          <span className="welcome-caption">WATCH · CREATE · CONNECT</span>
        </div>
      </section>

      <section className="feed-control" aria-label="Video discovery controls">
        <div className="feed-mobile-search">
          <label htmlFor="feed-search">Find a video</label>
          <input id="feed-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this preview feed..." />
        </div>
        <div className="category-scroller" role="group" aria-label="Filter videos by topic">
          {videoCategories.map((category) => (
            <button key={category} type="button" onClick={() => setActiveCategory(category)}
              aria-pressed={activeCategory === category}
              className={activeCategory === category ? "category-chip category-chip-active" : "category-chip"}>
              {category}
            </button>
          ))}
        </div>
      </section>

      <div className="feed-section-heading">
        <div>
          <span className="section-kicker">THE COMMUNITY FEED</span>
          <h2>{initialQuery ? "Search the preview feed" : "Picked to spark your curiosity"}</h2>
        </div>
        <span className="feed-count">{filteredVideos.length.toString().padStart(2, "0")} samples</span>
      </div>

      <div className="sample-notice"><span /> Preview layout · Sample cards only · No real uploads or playback yet</div>

      {filteredVideos.length ? (
        <div className="video-grid">
          {filteredVideos.map((video) => <VideoCard key={video.id} video={video} />)}
        </div>
      ) : (
        <div className="feed-empty">
          <div className="empty-clock"><Clock3 size={24} /></div>
          <h3>No matching sample videos</h3>
          <p>Try another search term or choose a different topic.</p>
          <button type="button" onClick={() => { setQuery(""); setActiveCategory("For you"); }}>Clear filters</button>
        </div>
      )}
    </div>
  );
}
