"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/components/providers/language-provider";

export type StudioUploadIntentState =
  | "RESERVED"
  | "ISSUED"
  | "RECEIVED"
  | "VERIFYING"
  | "QUEUED"
  | "COMPLETED"
  | "CANCELLED"
  | "EXPIRED"
  | "REJECTED"
  | "FAILED";

export type StudioUploadIntentSummary = {
  id: string;
  state: StudioUploadIntentState;
  declaredBytes: string;
  declaredMimeType: string;
  displayFilename: string;
  expiresAt: string;
  createdAt: string;
  updatedAt?: string;
  cancelledAt?: string | null;
};

type SelectedFileMetadata = {
  displayFilename: string;
  declaredBytes: number;
  declaredMimeType: string;
};

type Props = {
  videoId: string;
  initialIntent: StudioUploadIntentSummary | null;
};

type IntentResponse = {
  error?: string;
  uploadIntent?: StudioUploadIntentSummary;
  message?: string;
};

const MAX_DECLARED_BYTES = 4 * 1024 ** 3;
const ACTIVE_STATES = new Set<StudioUploadIntentState>([
  "RESERVED",
  "ISSUED",
  "RECEIVED",
  "VERIFYING",
  "QUEUED",
]);

function isActiveIntent(intent: StudioUploadIntentSummary | null): boolean {
  return Boolean(intent && ACTIVE_STATES.has(intent.state));
}

function formatBytes(bytes: number | string): string {
  const value = typeof bytes === "string" ? Number(bytes) : bytes;
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 1024) return `${value} B`;
  const units = ["KiB", "MiB", "GiB"];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

function stateLabel(
  state: StudioUploadIntentState,
  t: {
    studioIntentStateReserved: string;
    studioIntentStateIssued: string;
    studioIntentStateReceived: string;
    studioIntentStateVerifying: string;
    studioIntentStateQueued: string;
    studioIntentStateCompleted: string;
    studioIntentStateCancelled: string;
    studioIntentStateExpired: string;
    studioIntentStateRejected: string;
    studioIntentStateFailed: string;
  },
): string {
  const labels: Partial<Record<StudioUploadIntentState, string>> = {
    RESERVED: t.studioIntentStateReserved,
    ISSUED: t.studioIntentStateIssued,
    RECEIVED: t.studioIntentStateReceived,
    VERIFYING: t.studioIntentStateVerifying,
    QUEUED: t.studioIntentStateQueued,
    COMPLETED: t.studioIntentStateCompleted,
    CANCELLED: t.studioIntentStateCancelled,
    EXPIRED: t.studioIntentStateExpired,
    REJECTED: t.studioIntentStateRejected,
    FAILED: t.studioIntentStateFailed,
  };
  return labels[state] ?? state;
}

export function StudioUploadIntentPanel({ videoId, initialIntent }: Props) {
  const router = useRouter();
  const { language, t } = useLanguage();
  const [intent, setIntent] = useState(initialIntent);
  const [expanded, setExpanded] = useState(false);
  const [selectedFile, setSelectedFile] = useState<SelectedFileMetadata | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setIntent(initialIntent);
  }, [initialIntent]);

  // Re-check persisted non-terminal intents after a reload. GET also settles
  // expired RESERVED/ISSUED/RECEIVED intents and releases their reservation.
  useEffect(() => {
    const intentId = initialIntent?.id;
    const state = initialIntent?.state;
    if (!intentId || !state || !ACTIVE_STATES.has(state)) return;

    let current = true;
    void fetch(`/api/studio/uploads/${encodeURIComponent(intentId)}`, {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as IntentResponse;
        if (!response.ok || !payload.uploadIntent) throw new Error(payload.error ?? t.studioReservationError);
        if (current) setIntent(payload.uploadIntent);
      })
      .catch(() => {
        // Keep the last server-rendered safe status when a refresh is unavailable.
      });

    return () => {
      current = false;
    };
  }, [initialIntent?.id, initialIntent?.state, t.studioReservationError]);

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    // Drop the browser File reference immediately. Only primitive metadata survives.
    event.currentTarget.value = "";
    setError("");
    setMessage("");

    if (!file) return;
    const metadata: SelectedFileMetadata = {
      displayFilename: file.name,
      declaredBytes: file.size,
      declaredMimeType: file.type.trim().toLowerCase(),
    };
    const sameMetadata = selectedFile
      && selectedFile.displayFilename === metadata.displayFilename
      && selectedFile.declaredBytes === metadata.declaredBytes
      && selectedFile.declaredMimeType === metadata.declaredMimeType;

    if (!sameMetadata || !idempotencyKeyRef.current) {
      idempotencyKeyRef.current = globalThis.crypto.randomUUID();
    }
    setSelectedFile(metadata);
  }

  function clearSelectedFile() {
    setSelectedFile(null);
    idempotencyKeyRef.current = null;
    setError("");
    setMessage("");
  }

  async function prepareReservation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!selectedFile) {
      setError(t.studioUploadFileRequired);
      return;
    }
    if (!["video/mp4", "video/quicktime"].includes(selectedFile.declaredMimeType)) {
      setError(t.studioUploadFileTypeError);
      return;
    }
    if (!Number.isSafeInteger(selectedFile.declaredBytes)
      || selectedFile.declaredBytes <= 0
      || selectedFile.declaredBytes > MAX_DECLARED_BYTES) {
      setError(t.studioUploadFileSizeError);
      return;
    }

    const idempotencyKey = idempotencyKeyRef.current ?? globalThis.crypto.randomUUID();
    idempotencyKeyRef.current = idempotencyKey;
    setPreparing(true);

    try {
      const response = await fetch("/api/studio/uploads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        cache: "no-store",
        credentials: "same-origin",
        body: JSON.stringify({
          videoId,
          declaredBytes: selectedFile.declaredBytes,
          declaredMimeType: selectedFile.declaredMimeType,
          displayFilename: selectedFile.displayFilename,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as IntentResponse;
      if (!response.ok || !payload.uploadIntent) {
        if (response.status === 409) {
          setSelectedFile(null);
          idempotencyKeyRef.current = null;
          setExpanded(false);
          router.refresh();
        }
        throw new Error(payload.error ?? t.studioReservationError);
      }

      setIntent(payload.uploadIntent);
      setSelectedFile(null);
      idempotencyKeyRef.current = null;
      setExpanded(false);
      setMessage(t.studioReservationReserved);
    } catch (caught) {
      // Keep the same idempotency key for a retry if the result is unknown.
      setError(caught instanceof Error ? caught.message : t.studioReservationError);
    } finally {
      setPreparing(false);
    }
  }

  async function refreshIntentStatus() {
    if (!intent) return;
    setError("");
    setRefreshing(true);
    try {
      const response = await fetch(`/api/studio/uploads/${encodeURIComponent(intent.id)}`, {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });
      const payload = (await response.json().catch(() => ({}))) as IntentResponse;
      if (!response.ok || !payload.uploadIntent) {
        throw new Error(payload.error ?? t.studioReservationError);
      }
      setIntent(payload.uploadIntent);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t.studioReservationError);
    } finally {
      setRefreshing(false);
    }
  }

  async function cancelReservation() {
    if (!intent) return;
    setError("");
    setMessage("");
    setCancelling(true);
    try {
      const response = await fetch(`/api/studio/uploads/${encodeURIComponent(intent.id)}`, {
        method: "DELETE",
        cache: "no-store",
        credentials: "same-origin",
      });
      const payload = (await response.json().catch(() => ({}))) as IntentResponse;
      if (!response.ok || !payload.uploadIntent) {
        throw new Error(payload.error ?? t.studioReservationCancelError);
      }
      setIntent(payload.uploadIntent);
      setMessage(payload.uploadIntent.state === "EXPIRED"
        ? t.studioReservationExpired
        : t.studioReservationCancelled);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t.studioReservationCancelError);
    } finally {
      setCancelling(false);
    }
  }

  const active = isActiveIntent(intent);
  const canCancel = intent && ["RESERVED", "ISSUED"].includes(intent.state);

  return (
    <div className="mt-4 border-t border-white/10 pt-4">
      {intent ? (
        <section className="rounded-xl border border-sky-300/20 bg-sky-300/[0.04] p-4" aria-label={t.studioReservationTitle}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h4 className="font-medium text-white">{t.studioReservationTitle}</h4>
              <p className="mt-1 break-words text-sm text-gray-300">{intent.displayFilename}</p>
              <p className="mt-1 text-xs text-gray-400">
                {formatBytes(intent.declaredBytes)} · {intent.declaredMimeType} · {stateLabel(intent.state, t)}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                {t.studioReservationExpires}: {new Date(intent.expiresAt).toLocaleString(language)}
              </p>
            </div>
            <span className="rounded-full border border-sky-300/20 px-3 py-1 text-xs text-sky-100">
              {t.studioReservationStatus}: {stateLabel(intent.state, t)}
            </span>
          </div>
          {intent.state === "RESERVED" ? (
            <p className="mt-3 text-sm leading-6 text-sky-100">{t.studioReservationReserved}</p>
          ) : null}
          {intent.state === "EXPIRED" ? (
            <p className="mt-3 text-sm leading-6 text-gray-300">{t.studioReservationExpired}</p>
          ) : null}
          {intent.state === "CANCELLED" ? (
            <p className="mt-3 text-sm leading-6 text-gray-300">{t.studioReservationCancelled}</p>
          ) : null}
          <p className="mt-2 text-xs leading-5 text-gray-400">{t.studioReservationNotUploaded}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {active ? (
              <button
                type="button"
                onClick={refreshIntentStatus}
                disabled={refreshing || cancelling}
                className="min-h-10 rounded-full border border-white/15 px-4 py-2 text-xs text-gray-200 hover:bg-white/5 disabled:opacity-50"
              >
                {refreshing ? t.studioReservationRefreshing : t.studioReservationRefresh}
              </button>
            ) : null}
            {canCancel ? (
              <button
                type="button"
                onClick={cancelReservation}
                disabled={cancelling || refreshing}
                className="min-h-10 rounded-full border border-red-300/20 px-4 py-2 text-xs text-red-200 hover:bg-red-300/10 disabled:opacity-50"
              >
                {cancelling ? t.studioReservationCanceling : t.studioReservationCancel}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {!active ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => { setExpanded((value) => !value); setError(""); setMessage(""); }}
            aria-expanded={expanded}
            className="min-h-10 rounded-full border border-lime-300/30 px-4 py-2 text-xs font-medium text-lime-100 hover:bg-lime-300/10"
          >
            {expanded ? t.studioHideUploadPanel : t.studioPrepareUpload}
          </button>
          {expanded ? (
            <form onSubmit={prepareReservation} className="mt-4 space-y-3 rounded-xl border border-white/10 bg-black/20 p-4">
              <p className="text-sm leading-6 text-gray-300">{t.studioPrepareUploadHelp}</p>
              <label htmlFor={`studio-upload-file-${videoId}`} className="block text-sm font-medium text-gray-200">
                {t.studioChooseVideoFile}
              </label>
              <input
                id={`studio-upload-file-${videoId}`}
                type="file"
                accept="video/mp4,video/quicktime,.mp4,.mov"
                onChange={selectFile}
                disabled={preparing}
                className="block w-full text-sm text-gray-300 file:mr-3 file:rounded-full file:border-0 file:bg-lime-300 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-[#10150b] hover:file:bg-lime-200"
              />
              {selectedFile ? (
                <div className="rounded-lg border border-white/10 p-3 text-xs text-gray-300">
                  <p className="break-words">{t.studioSelectedFile}: {selectedFile.displayFilename}</p>
                  <p className="mt-1">{t.studioDeclaredFileSize}: {formatBytes(selectedFile.declaredBytes)}</p>
                  <p className="mt-1">{t.studioDeclaredFileType}: {selectedFile.declaredMimeType || "—"}</p>
                  <button type="button" onClick={clearSelectedFile} className="mt-2 text-lime-200 underline underline-offset-4">
                    {t.studioClearFile}
                  </button>
                </div>
              ) : null}
              <p className="rounded-lg border border-sky-300/15 bg-sky-300/5 p-3 text-xs leading-5 text-sky-100">
                {t.studioUploadMetadataOnlyNotice}
              </p>
              {error ? <p role="alert" className="text-sm text-red-200">{error}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={preparing || !selectedFile}
                  aria-busy={preparing}
                  className="min-h-10 rounded-full bg-lime-300 px-4 py-2 text-xs font-semibold text-[#10150b] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {preparing ? t.studioPreparingUpload : t.studioPrepareUploadButton}
                </button>
                <button
                  type="button"
                  disabled={preparing}
                  onClick={() => { setExpanded(false); setError(""); }}
                  className="min-h-10 rounded-full border border-white/15 px-4 py-2 text-xs text-gray-300 disabled:opacity-50"
                >
                  {t.studioHideUploadPanel}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {message ? <p role="status" aria-live="polite" className="mt-3 text-sm text-emerald-200">{message}</p> : null}
      {error && !expanded ? <p role="alert" className="mt-3 text-sm text-red-200">{error}</p> : null}
    </div>
  );
}
