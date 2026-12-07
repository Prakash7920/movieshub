"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/components/providers/language-provider";

type CreateChannelResponse = {
  error?: string;
  message?: string;
  channel?: { handle: string; name: string };
};

function makeHandle(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function CreateChannelForm() {
  const router = useRouter();
  const { t } = useLanguage();
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [description, setDescription] = useState("");
  const [handleEdited, setHandleEdited] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function updateName(value: string) {
    setName(value);
    if (!handleEdited) setHandle(makeHandle(value));
  }

  function updateHandle(value: string) {
    setHandleEdited(true);
    setHandle(value.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-+/, "").slice(0, 48));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        credentials: "same-origin",
        body: JSON.stringify({
          name: name.trim(),
          handle: handle.trim(),
          description: description.trim(),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as CreateChannelResponse;

      if (!response.ok) {
        setError(payload.error ?? t.createChannelError);
        return;
      }

      setMessage(t.createChannelSuccess);
      router.refresh();
    } catch {
      setError(t.createChannelError);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-5">
      <div>
        <label htmlFor="new-channel-name" className="mb-2 block text-sm font-medium text-gray-200">
          {t.createChannelNameLabel}
        </label>
        <input
          id="new-channel-name"
          name="name"
          value={name}
          onChange={(event) => updateName(event.target.value)}
          minLength={2}
          maxLength={100}
          autoComplete="organization"
          required
          placeholder={t.createChannelNamePlaceholder}
          className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-white outline-none transition focus:border-lime-300"
        />
      </div>

      <div>
        <label htmlFor="new-channel-handle" className="mb-2 block text-sm font-medium text-gray-200">
          {t.createChannelHandleLabel}
        </label>
        <div className="flex items-center rounded-xl border border-white/10 bg-black/20 px-4 focus-within:border-lime-300">
          <span className="text-sm text-gray-500">@</span>
          <input
            id="new-channel-handle"
            name="handle"
            value={handle}
            onChange={(event) => updateHandle(event.target.value)}
            minLength={3}
            maxLength={48}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            autoCapitalize="none"
            autoComplete="off"
            required
            placeholder={t.createChannelHandlePlaceholder}
            className="w-full bg-transparent px-2 py-3 text-white outline-none"
          />
        </div>
        <p className="mt-2 text-xs leading-5 text-gray-500">{t.createChannelHandleHelp}</p>
      </div>

      <div>
        <label htmlFor="new-channel-description" className="mb-2 block text-sm font-medium text-gray-200">
          {t.createChannelDescriptionLabel}
        </label>
        <textarea
          id="new-channel-description"
          name="description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={2000}
          rows={4}
          placeholder={t.createChannelDescriptionPlaceholder}
          className="w-full resize-y rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-white outline-none transition focus:border-lime-300"
        />
        <p className="mt-2 text-right text-xs text-gray-500">{description.length}/2000</p>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" aria-live="polite" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center justify-center rounded-full bg-lime-300 px-6 py-3 text-sm font-semibold text-[#10150b] transition hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? t.creatingChannel : t.createChannelButton}
        </button>
        <p className="text-xs text-gray-500">{t.createChannelOnlyProfileNote}</p>
      </div>
    </form>
  );
}
