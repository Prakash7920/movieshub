"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useLanguage } from "@/components/providers/language-provider";
import { StudioUploadIntentPanel, type StudioUploadIntentSummary } from "@/components/studio/studio-upload-intent-panel";

export type StudioDraftVideo = {
  id: string;
  title: string;
  description: string;
  visibility: "PRIVATE";
  status: "DRAFT";
  format: "STANDARD" | "SHORT";
  originalLanguage: string;
  category: string | null;
  tags: string[];
  createdAt: string;
  uploadIntent: StudioUploadIntentSummary | null;
};

type Props = {
  initialDrafts: StudioDraftVideo[];
};

type CreateDraftResponse = {
  error?: string;
  video?: Omit<StudioDraftVideo, "uploadIntent"> & { updatedAt?: string };
};

const fieldClassName =
  "w-full rounded-xl border border-white/10 bg-[#151515] px-4 py-3 text-white outline-none transition focus:border-lime-300 focus:ring-2 focus:ring-lime-300/15";

export function StudioDraftVideos({ initialDrafts }: Props) {
  const { language, t } = useLanguage();
  const [drafts, setDrafts] = useState(initialDrafts);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [format, setFormat] = useState<"STANDARD" | "SHORT">("STANDARD");
  const [originalLanguage, setOriginalLanguage] = useState("ta");
  const [category, setCategory] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setDrafts(initialDrafts);
  }, [initialDrafts]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    const cleanTitle = title.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 120) {
      setError(t.studioDraftTitleLengthError);
      return;
    }

    const tags = [...new Set(tagsText.split(",").map((tag) => tag.trim()).filter(Boolean))];
    if (tags.length > 10 || tags.some((tag) => tag.length > 30)) {
      setError(t.studioDraftTagsError);
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/studio/videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        credentials: "same-origin",
        body: JSON.stringify({
          title: cleanTitle,
          description: description.trim(),
          format,
          originalLanguage,
          category: category.trim() || undefined,
          tags,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as CreateDraftResponse;
      if (!response.ok || !data.video) {
        throw new Error(data.error ?? t.studioDraftCreateError);
      }

      const created: StudioDraftVideo = {
        id: data.video.id,
        title: data.video.title,
        description: data.video.description,
        visibility: "PRIVATE",
        status: "DRAFT",
        format: data.video.format,
        originalLanguage: data.video.originalLanguage,
        category: data.video.category,
        tags: data.video.tags,
        createdAt: data.video.createdAt,
        uploadIntent: null,
      };
      setDrafts((current) => [created, ...current.filter((draft) => draft.id !== created.id)].slice(0, 12));
      setTitle("");
      setDescription("");
      setFormat("STANDARD");
      setOriginalLanguage("ta");
      setCategory("");
      setTagsText("");
      setMessage(t.studioDraftCreatedMessage);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t.studioDraftCreateError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6">
      <section className="rounded-3xl border border-white/10 bg-white/5 p-5 sm:p-7" aria-labelledby="studio-create-draft-heading">
        <div className="mb-6">
          <h2 id="studio-create-draft-heading" className="text-xl font-semibold text-white">
            {t.studioCreateDraftTitle}
          </h2>
          <p className="mt-2 text-sm leading-6 text-gray-400">{t.studioCreateDraftDescription}</p>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div>
            <label htmlFor="studio-draft-title" className="mb-2 block text-sm font-medium text-gray-200">
              {t.studioDraftTitleLabel}
            </label>
            <input
              id="studio-draft-title"
              name="title"
              value={title}
              onChange={(event) => { setTitle(event.target.value); setError(""); setMessage(""); }}
              minLength={2}
              maxLength={120}
              required
              className={fieldClassName}
              placeholder={t.studioDraftTitlePlaceholder}
            />
            <p className="mt-1 text-right text-xs text-gray-500" aria-live="polite">{title.length}/120</p>
          </div>

          <div>
            <label htmlFor="studio-draft-description" className="mb-2 block text-sm font-medium text-gray-200">
              {t.studioDraftDescriptionLabel}
            </label>
            <textarea
              id="studio-draft-description"
              name="description"
              value={description}
              onChange={(event) => { setDescription(event.target.value); setError(""); setMessage(""); }}
              maxLength={5000}
              rows={5}
              className={fieldClassName + " resize-y"}
              placeholder={t.studioDraftDescriptionPlaceholder}
            />
            <p className="mt-1 text-right text-xs text-gray-500" aria-live="polite">{description.length}/5000</p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="studio-draft-format" className="mb-2 block text-sm font-medium text-gray-200">
                {t.studioDraftFormatLabel}
              </label>
              <select
                id="studio-draft-format"
                name="format"
                value={format}
                onChange={(event) => setFormat(event.target.value as "STANDARD" | "SHORT")}
                className={fieldClassName}
              >
                <option value="STANDARD">{t.studioDraftStandard}</option>
                <option value="SHORT">{t.studioDraftShort}</option>
              </select>
            </div>
            <div>
              <label htmlFor="studio-draft-language" className="mb-2 block text-sm font-medium text-gray-200">
                {t.studioDraftLanguageLabel}
              </label>
              <select
                id="studio-draft-language"
                name="originalLanguage"
                value={originalLanguage}
                onChange={(event) => setOriginalLanguage(event.target.value)}
                className={fieldClassName}
              >
                <option value="ta">{t.languageTamil}</option>
                <option value="en">{t.languageEnglish}</option>
                <option value="hi">{t.languageHindi}</option>
                <option value="te">{t.languageTelugu}</option>
                <option value="ml">{t.languageMalayalam}</option>
                <option value="kn">{t.languageKannada}</option>
              </select>
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="studio-draft-category" className="mb-2 block text-sm font-medium text-gray-200">
                {t.studioDraftCategoryLabel}
              </label>
              <input
                id="studio-draft-category"
                name="category"
                value={category}
                onChange={(event) => { setCategory(event.target.value); setError(""); setMessage(""); }}
                maxLength={48}
                className={fieldClassName}
                placeholder={t.studioDraftCategoryPlaceholder}
              />
            </div>
            <div>
              <label htmlFor="studio-draft-tags" className="mb-2 block text-sm font-medium text-gray-200">
                {t.studioDraftTagsLabel}
              </label>
              <input
                id="studio-draft-tags"
                name="tags"
                value={tagsText}
                onChange={(event) => { setTagsText(event.target.value); setError(""); setMessage(""); }}
                className={fieldClassName}
                placeholder={t.studioDraftTagsPlaceholder}
                aria-describedby="studio-draft-tags-help"
              />
              <p id="studio-draft-tags-help" className="mt-1 text-xs text-gray-500">{t.studioDraftTagsHelp}</p>
            </div>
          </div>

          <div className="rounded-xl border border-sky-300/15 bg-sky-300/5 p-3 text-sm leading-6 text-sky-100" role="note">
            {t.studioDraftMetadataOnlyNotice}
          </div>
          {error ? <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p> : null}
          {message ? <p role="status" aria-live="polite" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              aria-busy={saving}
              className="min-h-11 rounded-full bg-lime-300 px-6 py-3 text-sm font-semibold text-[#10150b] transition hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? t.studioCreatingDraft : t.studioCreateDraftButton}
            </button>
            <span className="text-xs text-gray-500">{t.studioDraftPrivateByDefault}</span>
          </div>
        </form>
      </section>

      <section className="rounded-3xl border border-white/10 bg-black/20 p-5 sm:p-7" aria-labelledby="studio-drafts-heading">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="studio-drafts-heading" className="text-xl font-semibold text-white">{t.studioDraftListTitle}</h2>
            <p className="mt-1 text-sm text-gray-400">{t.studioDraftListDescription}</p>
          </div>
          <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-gray-300">{drafts.length}</span>
        </div>

        {drafts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 p-5 text-sm text-gray-400">{t.studioNoDraftsYet}</p>
        ) : (
          <ul className="space-y-3">
            {drafts.map((draft) => (
              <li key={draft.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-semibold text-white">{draft.title}</h3>
                    {draft.description ? <p className="mt-1 line-clamp-2 text-sm leading-6 text-gray-400">{draft.description}</p> : null}
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-gray-400">
                      <span>{draft.format === "SHORT" ? t.studioDraftShort : t.studioDraftStandard}</span>
                      <span>·</span>
                      <span>{draft.originalLanguage.toUpperCase()}</span>
                      {draft.category ? <><span>·</span><span>{draft.category}</span></> : null}
                      {draft.tags.length ? <><span>·</span><span>{draft.tags.join(", ")}</span></> : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-3 py-1 text-xs font-medium text-amber-100">{t.studioDraftStatus}</span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-gray-300">{t.studioPrivateStatus}</span>
                  </div>
                </div>
                <p className="mt-3 text-xs text-gray-500">
                  {t.studioDraftCreatedAt}: {new Date(draft.createdAt).toLocaleDateString(language)}
                </p>
                <StudioUploadIntentPanel
                  videoId={draft.id}
                  initialIntent={draft.uploadIntent}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
