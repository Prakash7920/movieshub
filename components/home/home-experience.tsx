"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, RefreshCw } from "lucide-react";
import { useLanguage } from "@/components/providers/language-provider";

type HomeMovie = {
  id: string;
  slug: string;
  titleEn: string;
  titleTa: string;
  descriptionEn: string;
  descriptionTa: string;
  posterUrl: string;
  backdropUrl: string;
  language: string;
  releaseYear: number;
  runtimeMinutes: number;
  genre: string;
  isFeatured: boolean;
};

type CataloguePayload = {
  movies?: unknown;
};

function isHomeMovie(value: unknown): value is HomeMovie {
  if (!value || typeof value !== "object") return false;
  const movie = value as Partial<HomeMovie>;
  return (
    typeof movie.id === "string" &&
    typeof movie.slug === "string" &&
    typeof movie.titleEn === "string" &&
    typeof movie.titleTa === "string" &&
    typeof movie.descriptionEn === "string" &&
    typeof movie.descriptionTa === "string" &&
    typeof movie.posterUrl === "string" &&
    typeof movie.language === "string" &&
    typeof movie.releaseYear === "number" &&
    typeof movie.runtimeMinutes === "number" &&
    typeof movie.genre === "string" &&
    typeof movie.isFeatured === "boolean" &&
    typeof movie.backdropUrl === "string"
  );
}

function languageName(code: string, t: ReturnType<typeof useLanguage>["t"]) {
  const labels: Record<string, string> = {
    ta: t.languageTamil,
    en: t.languageEnglish,
    te: t.languageTelugu,
    ml: t.languageMalayalam,
    kn: t.languageKannada,
    hi: t.languageHindi,
    bn: t.languageBengali,
    mr: t.languageMarathi,
  };
  return labels[code.toLowerCase()] ?? code.toUpperCase();
}

export function HomeExperience() {
  const { language, t } = useLanguage();
  const [movies, setMovies] = useState<HomeMovie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    setLoading(true);
    setError(false);

    void fetch("/api/movies", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as CataloguePayload | null;
        if (!response.ok || !Array.isArray(payload?.movies)) {
          throw new Error("Catalogue unavailable.");
        }
        return payload.movies.filter(isHomeMovie);
      })
      .then((result) => {
        if (active) setMovies(result);
      })
      .catch((caught: unknown) => {
        if (!active || (caught instanceof Error && caught.name === "AbortError")) return;
        setMovies([]);
        setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [retryCount]);

  const featured = useMemo(
    () => movies.find((movie) => movie.isFeatured) ?? movies[0] ?? null,
    [movies],
  );
  const titleFor = (movie: HomeMovie) =>
    language === "ta" && movie.titleTa.trim() ? movie.titleTa : movie.titleEn;
  const descriptionFor = (movie: HomeMovie) =>
    language === "ta" && movie.descriptionTa.trim() ? movie.descriptionTa : movie.descriptionEn;
  const languageCodes = ["ta", "te", "ml", "kn", "hi", "en", "bn", "mr"];

  return (
    <main className="home-page">
      <div className="page-shell home-stack">
        <section
          className={`home-hero ${featured ? "home-hero--featured" : "home-hero--brand"}`}
          aria-labelledby="home-hero-title"
        >
          {featured && (featured.backdropUrl || featured.posterUrl) && (
            <Image
              src={featured.backdropUrl || featured.posterUrl}
              alt=""
              aria-hidden="true"
              fill
              priority
              sizes="(max-width: 680px) 100vw, 1280px"
              className="home-hero__backdrop"
              unoptimized
            />
          )}
          <div className="home-hero__veil" aria-hidden="true" />
          <div className="home-hero__content">
            <div className="home-hero__copy">
              <p className="home-eyebrow">
                {featured?.isFeatured ? t.homeFeaturedEyebrow : t.homeEyebrow}
              </p>
              <h1 id="home-hero-title" className="home-hero__title">
                {featured ? titleFor(featured) : t.homeHeroTitle}
              </h1>
              <p className="home-hero__description">
                {featured ? descriptionFor(featured) : t.homeHeroDescription}
              </p>

              {featured && (
                <div className="home-hero__meta" aria-label={t.catalogueMetadata}>
                  <span className="home-hero__meta-item">{featured.releaseYear}</span>
                  <span className="home-hero__meta-dot" aria-hidden="true" />
                  <span className="home-hero__meta-item">{featured.runtimeMinutes} {t.minutesLabel}</span>
                  <span className="home-hero__meta-dot" aria-hidden="true" />
                  <span className="home-hero__meta-item">{languageName(featured.language, t)}</span>
                </div>
              )}

              <div className="home-hero__actions">
                <Link href="/movies" className="home-action home-action--primary">
                  {t.exploreCatalogue}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link href="/auth/register" className="home-action home-action--secondary">
                  {t.createAccount}
                </Link>
              </div>

              <p className="home-preview-note">
                <span className="home-preview-note__mark" aria-hidden="true" />
                <span>{t.homePreviewNotice}</span>
              </p>
            </div>

            {featured && (
              <div className="home-hero__art" aria-hidden="true">
                <Image
                  src={featured.posterUrl}
                  alt=""
                  fill
                  sizes="(max-width: 900px) 34vw, 272px"
                  unoptimized
                />
              </div>
            )}
          </div>
        </section>

        <section className="home-shelf" aria-labelledby="home-shelf-title">
          <div className="home-shelf__heading">
            <div>
              <p className="home-eyebrow">{t.homeShelfEyebrow}</p>
              <h2 id="home-shelf-title" className="home-shelf__title">{t.homeShelfTitle}</h2>
              <p className="home-shelf__description">{t.homeShelfDescription}</p>
            </div>
            <Link href="/movies" className="home-shelf__link">
              {t.exploreMovies}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          {loading && (
            <div className="home-film-grid" aria-label={t.homeLoadingTitles} aria-busy="true">
              {Array.from({ length: 5 }).map((_, index) => (
                <div className="home-film-skeleton" key={index} aria-hidden="true" />
              ))}
            </div>
          )}

          {!loading && movies.length > 0 && (
            <div className="home-film-grid">
              {movies.slice(0, 5).map((movie) => {
                const title = titleFor(movie);
                return (
                  <Link
                    href={`/movies/${encodeURIComponent(movie.slug)}`}
                    className="home-film-card"
                    key={movie.id}
                    aria-label={`${title} · ${t.viewDetails}`}
                  >
                    <div className="home-film-card__poster">
                      <Image
                        src={movie.posterUrl}
                        alt=""
                        fill
                        sizes="(max-width: 680px) 45vw, (max-width: 900px) 22vw, 18vw"
                        unoptimized
                      />
                      <span className="home-film-card__language">{languageName(movie.language, t)}</span>
                    </div>
                    <h3 className="home-film-card__title">{title}</h3>
                    <p className="home-film-card__meta">
                      {movie.releaseYear} · {movie.genre}
                    </p>
                  </Link>
                );
              })}
            </div>
          )}

          {!loading && error && (
            <div className="home-catalogue-state" role="alert">
              <p>{t.homeCatalogueUnavailable}</p>
              <button
                type="button"
                className="home-catalogue-retry"
                onClick={() => setRetryCount((count) => count + 1)}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {t.retry}
              </button>
            </div>
          )}

          {!loading && !error && movies.length === 0 && (
            <p className="home-catalogue-state">{t.homeNoTitles}</p>
          )}

          <div className="home-language-row" aria-label={t.homeLanguageIntro}>
            <span>{t.homeLanguageIntro}</span>
            {languageCodes.map((code) => (
              <span className="home-language-chip" key={code}>{languageName(code, t)}</span>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
