"use client";

import { useCallback, useEffect, useState } from "react";

type Candidate = {
  id: string;
  versionNumber: number;
  sourceSha256: string;
  fileSizeBytes: string;
  detectedMimeType: string;
  durationSeconds: number | null;
  widthPixels: number | null;
  heightPixels: number | null;
  storageProvider: string | null;
  submissionRevision: {
    id: string;
    revisionNumber: number;
    title: string;
    synopsis: string;
    originalLanguage: string;
    runtimeMinutes: number;
    releaseYear: number;
    contentType: string;
  };
  uploadIntent: { mediaRole: string; territoryCode: string | null; status: string };
};
type Review = {
  id: string;
  assetVersionId: string;
  status: string;
  contentPolicyVersion: string;
  inspectionEvidenceReference: string;
  inspectionEvidenceSha256: string;
  sourceSha256: string;
  metadataSha256: string;
  titleSnapshot: string;
  originalLanguageSnapshot: string;
  runtimeMinutesSnapshot: number;
  releaseYearSnapshot: number;
  contentTypeSnapshot: string;
  proposedRating: string;
  contentDescriptors: string[];
  inspectionCompletedAt: string;
  submittedByUserId: string;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  reviewNotes: string | null;
  assetVersion: {
    id: string;
    versionNumber: number;
    status: string;
    sourceSha256: string;
    detectedMimeType: string;
    fileSizeBytes: string;
    uploadIntent: { mediaRole: string; territoryCode: string | null; status: string };
    submissionRevision: { id: string; revisionNumber: number; title: string; synopsis: string; originalLanguage: string; runtimeMinutes: number; releaseYear: number; contentType: string };
  };
  submittedBy: { id: string; email: string };
  reviewedBy: { id: string; email: string } | null;
};
type Attestations = {
  contentInspected: boolean;
  prohibitedContentClear: boolean;
  contextAndSafetyReviewed: boolean;
  classificationConfirmed: boolean;
  metadataAccuracyConfirmed: boolean;
  accessibilityReviewed: boolean;
};
const EMPTY_ATTESTATIONS: Attestations = {
  contentInspected: false,
  prohibitedContentClear: false,
  contextAndSafetyReviewed: false,
  classificationConfirmed: false,
  metadataAccuracyConfirmed: false,
  accessibilityReviewed: false,
};
const DESCRIPTORS = [
  "VIOLENCE", "GORE", "HORROR", "SEXUAL_CONTENT", "NUDITY", "STRONG_LANGUAGE",
  "SUBSTANCE_USE", "SELF_HARM", "DANGEROUS_BEHAVIOUR", "DISCRIMINATION", "FEAR", "THEMATIC_ELEMENTS",
];
const RATINGS = [
  ["U", "U"],
  ["UA_7_PLUS", "U/A 7+"],
  ["UA_13_PLUS", "U/A 13+"],
  ["UA_16_PLUS", "U/A 16+"],
  ["A", "A (blocked in initial pilot)"],
] as const;

export default function AdminMediaContentReviews() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [contentPolicyVersion, setContentPolicyVersion] = useState("NEXAFILM-CONTENT-1");
  const [inspectionEvidenceReference, setInspectionEvidenceReference] = useState("");
  const [inspectionEvidenceSha256, setInspectionEvidenceSha256] = useState("");
  const [inspectionCompletedAt, setInspectionCompletedAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [proposedRating, setProposedRating] = useState("U");
  const [contentDescriptors, setContentDescriptors] = useState<string[]>([]);
  const [attestations, setAttestations] = useState<Record<string, Attestations>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/media-content-reviews", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load content-review queue.");
      setCandidates(data.candidates ?? []);
      setReviews(data.reviews ?? []);
      setSelectedAssetId(current => current || data.candidates?.[0]?.id || "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load content-review queue.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function toggleDescriptor(value: string) {
    setContentDescriptors(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value]);
  }
  function setAttestation(id: string, key: keyof Attestations, value: boolean) {
    setAttestations(current => ({ ...current, [id]: { ...(current[id] ?? EMPTY_ATTESTATIONS), [key]: value } }));
  }

  async function submitInspection(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/media-content-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assetVersionId: selectedAssetId,
          contentPolicyVersion,
          inspectionEvidenceReference,
          inspectionEvidenceSha256,
          inspectionCompletedAt: new Date(inspectionCompletedAt).toISOString(),
          proposedRating,
          contentDescriptors,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to submit content inspection.");
      setMessage(data.message ?? "Content-inspection evidence recorded as PENDING.");
      setInspectionEvidenceReference(""); setInspectionEvidenceSha256("");
      setContentDescriptors([]);
      await load();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to submit content inspection.");
    } finally { setBusy(false); }
  }

  async function decide(review: Review, status: "APPROVED" | "NEEDS_CHANGES" | "REJECTED") {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/media-content-reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: review.id,
          status,
          reviewNotes: notes[review.id] ?? undefined,
          ...(status === "APPROVED" ? (attestations[review.id] ?? EMPTY_ATTESTATIONS) : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to record content decision.");
      setMessage(data.message ?? "Content decision recorded.");
      await load();
    } catch (decisionError) {
      setError(decisionError instanceof Error ? decisionError.message : "Unable to record content decision.");
    } finally { setBusy(false); }
  }

  const selected = candidates.find(item => item.id === selectedAssetId);
  const pendingReviews = reviews.filter(item => item.status === "PENDING");

  return (
    <section className="page-shell py-10">
      <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">Media safety / C3-I6</p>
            <h2 className="mt-2 text-2xl font-bold text-white">Human content moderation & classification</h2>
            <p className="mt-2 max-w-3xl text-sm text-slate-400">
              Independent human review of the exact, technically approved immutable asset version. Rights approval is rechecked separately.
            </p>
          </div>
          <button type="button" disabled={busy} onClick={() => void load()} className="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Refresh queue</button>
        </div>

        <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-500/5 p-4 text-sm text-amber-100">
          This panel does not play, stream or download the source asset. Inspect the actual work only through the separately approved restricted process before recording evidence. Proposed ratings are internal review data, not a legal classification or a public label. A-rated content cannot be approved in the initial pilot.
        </div>

        {error && <p role="alert" className="mt-4 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
        {message && <p role="status" className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p>}

        <div className="mt-7 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <form onSubmit={submitInspection} className="space-y-4 rounded-xl border border-white/10 p-4">
            <h3 className="text-lg font-semibold text-white">Record actual-content inspection</h3>
            <label className="block text-xs text-slate-300">Technically approved asset version
              <select required value={selectedAssetId} onChange={event => setSelectedAssetId(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white">
                <option value="">Select asset version</option>
                {candidates.map(item => <option key={item.id} value={item.id}>{item.submissionRevision.title} · revision {item.submissionRevision.revisionNumber} · asset v{item.versionNumber}</option>)}
              </select>
            </label>
            {selected && (
              <div className="rounded-lg bg-slate-900/80 p-3 text-xs text-slate-300">
                <p>Exact source SHA-256: {selected.sourceSha256}</p>
                <p className="mt-1">File: {selected.detectedMimeType} · {selected.fileSizeBytes} bytes · {selected.durationSeconds ?? "duration unavailable"} sec</p>
                <p className="mt-1">Language / role / territory: {selected.submissionRevision.originalLanguage} / {selected.uploadIntent.mediaRole} / {selected.uploadIntent.territoryCode ?? "not set"}</p>
                <p className="mt-1">Revision metadata: {selected.submissionRevision.contentType} · {selected.submissionRevision.runtimeMinutes} min · {selected.submissionRevision.releaseYear}</p>
                <p className="mt-2"><strong>Synopsis snapshot:</strong> {selected.submissionRevision.synopsis}</p>
              </div>
            )}
            <label className="block text-xs text-slate-300">Content policy version
              <input required value={contentPolicyVersion} onChange={event => setContentPolicyVersion(event.target.value)} maxLength={80} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
            </label>
            <label className="block text-xs text-slate-300">Restricted inspection-evidence reference (not a URL)
              <input required value={inspectionEvidenceReference} onChange={event => setInspectionEvidenceReference(event.target.value)} maxLength={300} placeholder="ModerationVault/NexaFilm/REPORT-001" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
            </label>
            <label className="block text-xs text-slate-300">Inspection-evidence SHA-256
              <input required value={inspectionEvidenceSha256} onChange={event => setInspectionEvidenceSha256(event.target.value)} maxLength={64} minLength={64} placeholder="64 lowercase hexadecimal characters" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
            </label>
            <label className="block text-xs text-slate-300">Inspection completed at
              <input required type="datetime-local" value={inspectionCompletedAt} onChange={event => setInspectionCompletedAt(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
            </label>
            <label className="block text-xs text-slate-300">Proposed internal age rating
              <select value={proposedRating} onChange={event => setProposedRating(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white">
                {RATINGS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <fieldset>
              <legend className="text-xs font-semibold text-slate-300">Content descriptors observed</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {DESCRIPTORS.map(value => (
                  <label key={value} className="flex items-center gap-2 text-xs text-slate-300">
                    <input type="checkbox" checked={contentDescriptors.includes(value)} onChange={() => toggleDescriptor(value)} />
                    {value.replaceAll("_", " ").toLowerCase()}
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit" disabled={busy || !selectedAssetId} className="w-full rounded-lg bg-cyan-500 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
              Record as pending for independent review
            </button>
          </form>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Independent reviewer queue</h3>
              <span className="text-xs text-slate-400">{pendingReviews.length} pending</span>
            </div>
            {reviews.length === 0 && <p className="rounded-xl border border-white/10 p-5 text-sm text-slate-400">No content-review records yet.</p>}
            {reviews.map(review => (
              <article key={review.id} className="rounded-xl border border-white/10 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="font-semibold text-white">{review.titleSnapshot} · asset v{review.assetVersion.versionNumber}</h4>
                    <p className="mt-1 text-xs text-slate-400">Revision {review.assetVersion.submissionRevision.revisionNumber} · {review.originalLanguageSnapshot} · {review.runtimeMinutesSnapshot} min · {review.releaseYearSnapshot} · {review.contentTypeSnapshot}</p>
                    <p className="mt-2 text-xs text-slate-300"><strong>Synopsis snapshot:</strong> {review.assetVersion.submissionRevision.synopsis}</p>
                  </div>
                  <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-slate-200">{review.status}</span>
                </div>
                <div className="mt-3 space-y-1 text-xs text-slate-300">
                  <p>Proposed rating: {review.proposedRating.replaceAll("_", " ")}</p>
                  <p>Descriptors: {review.contentDescriptors.length ? review.contentDescriptors.join(", ") : "None recorded"}</p>
                  <p>Source SHA-256: {review.sourceSha256}</p>
                  <p>Restricted evidence: {review.inspectionEvidenceReference} · {review.inspectionEvidenceSha256}</p>
                  <p>Submitted by: {review.submittedBy.email}</p>
                  {review.reviewedBy && <p>Reviewed by: {review.reviewedBy.email}</p>}
                  {review.reviewNotes && <p>Decision notes: {review.reviewNotes}</p>}
                </div>
                {review.status === "PENDING" && (
                  <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
                    <p className="text-xs font-semibold text-slate-200">Independent reviewer attestations (all required for approval)</p>
                    {([
                      ["contentInspected", "I inspected the actual full work in the restricted review process."],
                      ["prohibitedContentClear", "Prohibited-content screening is complete; unresolved safety/legal issues are absent."],
                      ["contextAndSafetyReviewed", "Context, theme, impact, safeguarding and escalation risks are reviewed."],
                      ["classificationConfirmed", "The internal proposed rating and content descriptors accurately reflect the work."],
                      ["metadataAccuracyConfirmed", "The title, language, synopsis context and exact revision metadata match."],
                      ["accessibilityReviewed", "Captions/subtitles and applicable accessibility metadata have been reviewed."],
                    ] as Array<[keyof Attestations, string]>).map(([key, label]) => (
                      <label key={key} className="flex items-start gap-2 text-xs text-slate-300">
                        <input type="checkbox" checked={(attestations[review.id] ?? EMPTY_ATTESTATIONS)[key]} onChange={event => setAttestation(review.id, key, event.target.checked)} />
                        <span>{label}</span>
                      </label>
                    ))}
                    <label className="block text-xs text-slate-300">Decision reason (required for Needs Changes / Reject)
                      <textarea value={notes[review.id] ?? ""} onChange={event => setNotes(current => ({ ...current, [review.id]: event.target.value }))} rows={2} maxLength={1000} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} onClick={() => void decide(review, "APPROVED")} className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50">Approve content review</button>
                      <button type="button" disabled={busy} onClick={() => void decide(review, "NEEDS_CHANGES")} className="rounded-lg border border-amber-300/40 px-3 py-2 text-xs font-semibold text-amber-100 disabled:opacity-50">Needs changes</button>
                      <button type="button" disabled={busy} onClick={() => void decide(review, "REJECTED")} className="rounded-lg border border-red-300/40 px-3 py-2 text-xs font-semibold text-red-100 disabled:opacity-50">Reject</button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
