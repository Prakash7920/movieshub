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
  submissionRevision: { id: string; revisionNumber: number; title: string };
  uploadIntent: { mediaRole: string; territoryCode: string | null; status: string };
};
type TechnicalReview = {
  id: string;
  status: string;
  scannerName: string;
  scannerVersion: string;
  scanPolicyVersion: string;
  evidenceReference: string;
  evidenceSha256: string;
  sourceSha256: string;
  fileSizeBytes: string;
  detectedMimeType: string;
  durationSeconds: number | null;
  widthPixels: number | null;
  heightPixels: number | null;
  malwareScanClean: boolean;
  fileSignatureVerified: boolean;
  mediaProbePassed: boolean;
  parserSandboxPassed: boolean;
  scanCompletedAt: string;
  submittedByUserId: string;
  reviewedByUserId: string | null;
  reviewNotes: string | null;
  assetVersion: {
    id: string; versionNumber: number; status: string; sourceSha256: string;
    fileSizeBytes: string; detectedMimeType: string; durationSeconds: number | null;
    widthPixels: number | null; heightPixels: number | null;
    uploadIntent: { mediaRole: string; territoryCode: string | null; status: string };
    submissionRevision: { id: string; revisionNumber: number; title: string };
  };
  submittedBy: { id: string; email: string };
  reviewedBy: { id: string; email: string } | null;
};
type Attestations = { evidenceInspected: boolean; fileFactsMatched: boolean; technicalCriteriaConfirmed: boolean };
const emptyAttestations: Attestations = {
  evidenceInspected: false,
  fileFactsMatched: false,
  technicalCriteriaConfirmed: false,
};

export default function AdminMediaTechnicalReviews() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [reviews, setReviews] = useState<TechnicalReview[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [scannerName, setScannerName] = useState("");
  const [scannerVersion, setScannerVersion] = useState("");
  const [scanPolicyVersion, setScanPolicyVersion] = useState("NEXAFILM-TECH-1");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [evidenceSha256, setEvidenceSha256] = useState("");
  const [scanCompletedAt, setScanCompletedAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [checks, setChecks] = useState({
    malwareScanClean: true,
    fileSignatureVerified: true,
    mediaProbePassed: true,
    parserSandboxPassed: true,
  });
  const [attestations, setAttestations] = useState<Record<string, Attestations>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/media-technical-reviews", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load technical-review queue.");
      setCandidates(data.candidates ?? []);
      setReviews(data.reviews ?? []);
      setSelectedAssetId(current => current || data.candidates?.[0]?.id || "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load technical-review queue.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function submitEvidence(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/media-technical-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assetVersionId: selectedAssetId,
          scannerName,
          scannerVersion,
          scanPolicyVersion,
          evidenceReference,
          evidenceSha256,
          scanCompletedAt: new Date(scanCompletedAt).toISOString(),
          ...checks,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to submit scan evidence.");
      setMessage(data.message ?? "Technical scan evidence saved as PENDING.");
      setEvidenceReference(""); setEvidenceSha256("");
      await load();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to submit scan evidence.");
    } finally { setBusy(false); }
  }

  function setAttestation(id: string, key: keyof Attestations, value: boolean) {
    setAttestations(current => ({
      ...current,
      [id]: { ...(current[id] ?? emptyAttestations), [key]: value },
    }));
  }

  async function decide(review: TechnicalReview, status: "APPROVED" | "REJECTED") {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/media-technical-reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: review.id,
          status,
          reviewNotes: notes[review.id] ?? undefined,
          ...(status === "APPROVED" ? (attestations[review.id] ?? emptyAttestations) : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to record technical decision.");
      setMessage(data.message ?? "Technical decision recorded.");
      await load();
    } catch (decisionError) {
      setError(decisionError instanceof Error ? decisionError.message : "Unable to record technical decision.");
    } finally { setBusy(false); }
  }

  return (
    <section className="page-shell py-10">
      <div className="rounded-2xl border border-white/10 bg-slate-950/70 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">Media safety / C3-I5</p>
            <h2 className="mt-2 text-2xl font-bold text-white">Asset technical inspection</h2>
            <p className="mt-2 max-w-3xl text-sm text-slate-400">
              Restricted scan-evidence intake and independent human decision for one exact immutable asset version.
            </p>
          </div>
          <button type="button" onClick={() => void load()} className="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white">Refresh queue</button>
        </div>

        {error && <p role="alert" className="mt-4 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
        {message && <p role="status" className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p>}

        <div className="mt-7 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <form onSubmit={submitEvidence} className="space-y-4 rounded-xl border border-white/10 p-4">
            <h3 className="text-lg font-semibold text-white">Record scan evidence</h3>
            <label className="block text-xs text-slate-300">Eligible quarantined asset version
              <select required value={selectedAssetId} onChange={event => setSelectedAssetId(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white">
                <option value="">Select asset version</option>
                {candidates.map(item => <option key={item.id} value={item.id}>{item.submissionRevision.title} · v{item.submissionRevision.revisionNumber} · asset v{item.versionNumber}</option>)}
              </select>
            </label>
            {candidates.find(item => item.id === selectedAssetId) && (
              <div className="rounded-lg bg-slate-900/80 p-3 text-xs text-slate-300">
                <p>SHA-256: {candidates.find(item => item.id === selectedAssetId)?.sourceSha256}</p>
                <p className="mt-1">File: {candidates.find(item => item.id === selectedAssetId)?.detectedMimeType} · {candidates.find(item => item.id === selectedAssetId)?.fileSizeBytes} bytes</p>
                <p className="mt-1">Role / territory: {candidates.find(item => item.id === selectedAssetId)?.uploadIntent.mediaRole} / {candidates.find(item => item.id === selectedAssetId)?.uploadIntent.territoryCode}</p>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-slate-300">Scanner / inspection tool
                <input required value={scannerName} onChange={event => setScannerName(event.target.value)} maxLength={100} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
              </label>
              <label className="block text-xs text-slate-300">Scanner version
                <input required value={scannerVersion} onChange={event => setScannerVersion(event.target.value)} maxLength={80} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
              </label>
            </div>
            <label className="block text-xs text-slate-300">Technical policy version
              <input required value={scanPolicyVersion} onChange={event => setScanPolicyVersion(event.target.value)} maxLength={80} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
            </label>
            <label className="block text-xs text-slate-300">Restricted scan-report reference (not a URL)
              <input required value={evidenceReference} onChange={event => setEvidenceReference(event.target.value)} maxLength={300} placeholder="InspectionVault/NexaFilm/REPORT-001" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
            </label>
            <label className="block text-xs text-slate-300">Scan-report SHA-256
              <input required value={evidenceSha256} onChange={event => setEvidenceSha256(event.target.value)} maxLength={64} minLength={64} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 font-mono text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-300">Scan completed at
              <input required type="datetime-local" value={scanCompletedAt} onChange={event => setScanCompletedAt(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
            </label>
            <div className="space-y-2">
              {([
                ["malwareScanClean", "Malware scan clean"],
                ["fileSignatureVerified", "File signature / MIME verified"],
                ["mediaProbePassed", "Media probe passed"],
                ["parserSandboxPassed", "Parser sandbox passed"],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={checks[key]} onChange={event => setChecks(current => ({ ...current, [key]: event.target.checked }))} />
                  {label}
                </label>
              ))}
            </div>
            <button type="submit" disabled={busy || !selectedAssetId} className="rounded-full bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
              Save as pending evidence
            </button>
          </form>

          <div className="space-y-4">
            <h3 className="text-lg font-semibold text-white">Independent review queue</h3>
            {reviews.length === 0 && <p className="rounded-xl border border-white/10 p-5 text-sm text-slate-400">No technical-review records yet.</p>}
            {reviews.map(review => {
              const flags = attestations[review.id] ?? emptyAttestations;
              const canApprove = flags.evidenceInspected && flags.fileFactsMatched && flags.technicalCriteriaConfirmed;
              return (
                <article key={review.id} className="rounded-xl border border-white/10 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold text-white">{review.assetVersion.submissionRevision.title} · asset v{review.assetVersion.versionNumber}</h4>
                    <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200">{review.status}</span>
                  </div>
                  <p className="mt-2 break-all text-xs text-slate-400">Asset SHA-256: {review.sourceSha256}</p>
                  <p className="mt-1 break-all text-xs text-slate-400">Report SHA-256: {review.evidenceSha256}</p>
                  <p className="mt-1 text-xs text-slate-400">Scanner: {review.scannerName} {review.scannerVersion} · Policy {review.scanPolicyVersion}</p>
                  <p className="mt-1 text-xs text-slate-400">File: {review.detectedMimeType} · {review.fileSizeBytes} bytes</p>
                  <p className="mt-1 text-xs text-slate-400">Checks: malware {String(review.malwareScanClean)}, signature {String(review.fileSignatureVerified)}, probe {String(review.mediaProbePassed)}, sandbox {String(review.parserSandboxPassed)}</p>
                  <p className="mt-1 text-xs text-slate-400">Submitted by: {review.submittedBy.email}</p>
                  {review.status === "PENDING" && (
                    <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-amber-200">Reviewer must be different from submitter</p>
                      {([
                        ["evidenceInspected", "I inspected the actual restricted scan report"],
                        ["fileFactsMatched", "I matched report facts to this exact immutable file version"],
                        ["technicalCriteriaConfirmed", "I confirmed all four technical safety checks passed"],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="flex items-start gap-2 text-xs text-slate-300">
                          <input type="checkbox" checked={flags[key]} onChange={event => setAttestation(review.id, key, event.target.checked)} />
                          {label}
                        </label>
                      ))}
                      <label className="block text-xs text-slate-300">Review / rejection note
                        <textarea value={notes[review.id] ?? ""} onChange={event => setNotes(current => ({ ...current, [review.id]: event.target.value }))} rows={2} maxLength={1000} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 p-3 text-sm text-white" />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busy || !canApprove} onClick={() => void decide(review, "APPROVED")} className="rounded-full bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">Approve technical review</button>
                        <button type="button" disabled={busy || (notes[review.id] ?? "").trim().length < 3} onClick={() => void decide(review, "REJECTED")} className="rounded-full border border-red-400/40 px-4 py-2 text-xs font-semibold text-red-200 disabled:opacity-40">Reject asset version</button>
                      </div>
                    </div>
                  )}
                  {review.reviewNotes && <p className="mt-3 text-xs text-slate-400">Decision note: {review.reviewNotes}</p>}
                </article>
              );
            })}
          </div>
        </div>
        <p className="mt-6 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-100">
          This workflow records and independently reviews referenced scan evidence; it does not run a scanner or media probe. Scanner integration and approved tooling remain separate work. READY_FOR_REVIEW means only that the asset may enter a separate content-moderation queue. It does not publish content, create a Movie or enable playback.
        </p>
      </div>
    </section>
  );
}
