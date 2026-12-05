"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useLanguage } from "@/components/providers/language-provider";

type Props = { handle: string; initialName: string; initialDescription: string };
type UpdateResponse = {
  error?: string;
  channel?: { name: string; description: string | null };
};

export function ChannelProfileSettingsForm({ handle, initialName, initialDescription }: Props) {
  const { t } = useLanguage();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [savedName, setSavedName] = useState(initialName);
  const [savedDescription, setSavedDescription] = useState(initialDescription);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const changed = name !== savedName || description !== savedDescription;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const cleanName = name.trim();
    const cleanDescription = description.trim();
    if (cleanName.length < 2) return setError(t.channelNameMinError);
    if (cleanName.length > 100) return setError(t.channelNameMaxError);
    if (cleanDescription.length > 2000) return setError(t.channelDescriptionMaxError);
    if (!changed) return;

    setSaving(true);
    try {
      const response = await fetch(`/api/channels/${encodeURIComponent(handle)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ name: cleanName, description: cleanDescription || null }),
      });
      const data = (await response.json().catch(() => ({}))) as UpdateResponse;
      if (!response.ok || !data.channel) {
        throw new Error(data.error ?? t.channelProfileSaveError);
      }
      const nextDescription = data.channel.description ?? "";
      setName(data.channel.name);
      setDescription(nextDescription);
      setSavedName(data.channel.name);
      setSavedDescription(nextDescription);
      setMessage(t.channelProfileSaved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t.channelProfileSaveError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6" aria-labelledby="channel-profile-heading">
      <div>
        <h3 id="channel-profile-heading" className="text-lg font-semibold text-white">{t.channelProfileDetails}</h3>
        <p className="mt-1 text-sm text-gray-400">{t.channelProfileDetailsDescription}</p>
      </div>
      <div>
        <label htmlFor="channel-handle" className="mb-2 block text-sm text-gray-200">{t.channelHandle}</label>
        <input id="channel-handle" readOnly value={`@${handle}`} className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-gray-400" />
        <p className="mt-2 text-xs text-gray-500">
          {t.channelHandleReadOnlyHelp} · <Link className="text-lime-200 underline" href={`/channels/${encodeURIComponent(handle)}`}>{t.viewPublicChannel}</Link>
        </p>
      </div>
      <div>
        <label htmlFor="channel-name" className="mb-2 block text-sm text-gray-200">{t.channelName}</label>
        <input id="channel-name" value={name} onChange={event => { setName(event.target.value); setError(""); setMessage(""); }} minLength={2} maxLength={100} required className="w-full rounded-xl border border-white/10 bg-[#151515] px-4 py-3 text-white focus:border-lime-300" />
        <p className="mt-2 text-xs text-gray-500">{t.channelNameHelp}</p>
      </div>
      <div>
        <label htmlFor="channel-description" className="mb-2 block text-sm text-gray-200">{t.channelDescription}</label>
        <textarea id="channel-description" value={description} onChange={event => { setDescription(event.target.value); setError(""); setMessage(""); }} maxLength={2000} rows={6} className="w-full resize-y rounded-xl border border-white/10 bg-[#151515] px-4 py-3 text-white focus:border-lime-300" />
        <p className="mt-2 flex justify-between gap-2 text-xs text-gray-500">
          <span>{t.channelDescriptionHelp}</span><span aria-live="polite">{description.length}/2000</span>
        </p>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p> : null}
      {message ? <p role="status" aria-live="polite" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p> : null}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving || !changed} aria-busy={saving} className="min-h-11 rounded-full bg-lime-300 px-6 py-3 text-sm font-semibold text-[#10150b] disabled:opacity-50">
          {saving ? t.savingChannelProfile : t.saveChannelProfile}
        </button>
        {!changed ? <span className="text-xs text-gray-500">{t.noChannelProfileChanges}</span> : null}
      </div>
    </form>
  );
}
