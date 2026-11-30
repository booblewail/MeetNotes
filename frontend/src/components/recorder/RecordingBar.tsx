"use client";

import { memo, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookmarkPlus,
  Download,
  Mic,
  MonitorSpeaker,
  Pause,
  Play,
  Radio,
  ShieldAlert,
  Square,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { formatOffsetMs } from "@/lib/markdown";
import type { ClientControlMessage } from "@/hooks/useSessionSocket";
import { useAudioCapture } from "@/hooks/useAudioCapture";
import { useSessionStore } from "@/store/sessionStore";

interface RecordingBarProps {
  sessionId: string;
  sendAudioChunk: (offsetMs: number, pcmBuffer: ArrayBuffer) => Promise<void> | void;
  sendControl: (payload: ClientControlMessage) => Promise<boolean>;
  onOpenExport: () => void;
}

const DEMO_UTTERANCES: Array<{
  speaker: string;
  text: string;
  confidence: number;
  forcePass1?: boolean;
}> = [
  {
    speaker: "Speaker 1",
    text: "Let's move to authentication and API gateway design for our Q4 launch.",
    confidence: 0.96,
  },
  {
    speaker: "Speaker 2",
    text: "We decided to adopt OAuth2 with PKCE and short-lived rotating JWT refresh tokens.",
    confidence: 0.97,
    forcePass1: true,
  },
  {
    speaker: "Speaker 1",
    text: "Next topic: database indexing and hybrid search latency targets.",
    confidence: 0.68,
  },
  {
    speaker: "Speaker 2",
    text: "Alice will benchmark pgvector HNSW recall and tsvector Reciprocal Rank Fusion by Friday.",
    confidence: 0.95,
    forcePass1: true,
  },
  {
    speaker: "Speaker 1",
    text: "Next topic: release timeline and mobile PWA checklist. Should we enable delete_after_processing by default?",
    confidence: 0.94,
    forcePass1: true,
  },
];

const MIC_BAR_COUNT = 8;

const MicLevelMeter = memo(function MicLevelMeter({
  active,
  micLevelRef,
}: {
  active: boolean;
  micLevelRef: RefObject<number>;
}) {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const prevMaskRef = useRef(0);

  useEffect(() => {
    const resetBars = () => {
      if (prevMaskRef.current === 0) return;
      prevMaskRef.current = 0;
      for (let i = 0; i < MIC_BAR_COUNT; i += 1) {
        const el = barRefs.current[i];
        if (!el) continue;
        el.classList.remove("bg-emerald-500");
        el.classList.add("bg-border-strong");
      }
    };

    if (!active) {
      resetBars();
      return;
    }

    let rafId = 0;
    const tick = () => {
      const level = micLevelRef.current ?? 0;
      let nextMask = 0;
      for (let i = 0; i < MIC_BAR_COUNT; i += 1) {
        const threshold = ((i + 1) / MIC_BAR_COUNT) * 0.7;
        if (level >= threshold) {
          nextMask |= 1 << i;
        }
      }
      if (nextMask !== prevMaskRef.current) {
        const changed = nextMask ^ prevMaskRef.current;
        prevMaskRef.current = nextMask;
        for (let i = 0; i < MIC_BAR_COUNT; i += 1) {
          if ((changed & (1 << i)) === 0) continue;
          const el = barRefs.current[i];
          if (!el) continue;
          const barActive = (nextMask & (1 << i)) !== 0;
          el.classList.toggle("bg-emerald-500", barActive);
          el.classList.toggle("bg-border-strong", !barActive);
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      resetBars();
    };
  }, [active, micLevelRef]);

  return (
    <div
      className="hidden sm:flex items-end gap-0.5 h-3.5"
      aria-label="Microphone and audio input level"
    >
      {Array.from({ length: MIC_BAR_COUNT }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          className="w-0.5 rounded-full bg-border-strong transition-colors"
          style={{ height: `${35 + (i % 4) * 18}%` }}
        />
      ))}
    </div>
  );
});

export function RecordingBar({
  sessionId,
  sendAudioChunk,
  sendControl,
  onOpenExport,
}: RecordingBarProps) {
  const status = useSessionStore((s) => s.status);
  const durationMs = useSessionStore((s) => s.durationMs);
  const wsConnected = useSessionStore((s) => s.wsConnected);
  const sttMode = useSessionStore((s) => s.sttMode);
  const bufferedChunkCount = useSessionStore((s) => s.bufferedChunkCount);
  const hydrateSession = useSessionStore((s) => s.hydrateSession);

  const [pinToast, setPinToast] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [redacting, setRedacting] = useState(false);
  const redactDialogRef = useRef<HTMLDialogElement | null>(null);

  const handleSpeechChunk = useCallback(
    (offsetMs: number, buf: ArrayBuffer) => {
      void sendAudioChunk(offsetMs, buf);
    },
    [sendAudioChunk]
  );

  const {
    isRecording,
    isPaused,
    isSpeechActive,
    vadEngine,
    micLevelRef,
    elapsedMs,
    micError,
    captureMode,
    setCaptureMode,
    supportsTabAudio,
    tabAudioActive,
    tabAudioLabel,
    tabNotice,
    currentOffsetMs,
    start,
    attachTabAudio,
    detachTabAudio,
    pause,
    resume,
    stop,
  } = useAudioCapture({
    initialElapsedMs: durationMs,
    onSpeechChunk: handleSpeechChunk,
  });

  const handlePinMoment = useCallback(async () => {
    const offset = isRecording ? currentOffsetMs() : durationMs;
    const label = `Pinned at ${formatOffsetMs(offset)}`;
    const sent = await sendControl({
      type: "pin_moment",
      offset_ms: offset,
      label,
    });
    if (!sent) {
      await api.pinMoment(sessionId, offset, label);
    }
    setPinToast(`Pinned ${formatOffsetMs(offset)}`);
    setTimeout(() => setPinToast(null), 2200);
  }, [currentOffsetMs, durationMs, isRecording, sendControl, sessionId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        void handlePinMoment();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlePinMoment]);

  useEffect(() => {
    const dialog = redactDialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const handleStopAndConsolidate = async () => {
    if (isRecording) {
      await stop();
    }
    const sent = await sendControl({ type: "stop_session" });
    if (!sent) {
      const updated = await api.stopSession(sessionId, true);
      hydrateSession(updated);
    }
  };

  const handleConfirmRedact = async () => {
    setRedacting(true);
    try {
      const offset = isRecording ? currentOffsetMs() : durationMs;
      const sent = await sendControl({
        type: "redact_window",
        window_ms: 120_000,
        current_offset_ms: offset,
      });
      if (!sent) {
        await api.redactWindow(sessionId, 120_000, offset);
        const refreshed = await api.getSession(sessionId);
        hydrateSession(refreshed);
      }
      redactDialogRef.current?.close();
    } finally {
      setRedacting(false);
    }
  };

  const handleSimulateConversation = async () => {
    if (simulating) return;
    setSimulating(true);
    try {
      let cursor = Math.max(currentOffsetMs(), durationMs);
      for (const item of DEMO_UTTERANCES) {
        const startMs = cursor + 800;
        const endMs = startMs + 4200;
        cursor = endMs;
        await sendControl({
          type: "simulate_utterance",
          speaker_label: item.speaker,
          text: item.text,
          start_ms: startMs,
          end_ms: endMs,
          confidence: item.confidence,
          force_pass1: Boolean(item.forcePass1),
        });
        await new Promise((r) => setTimeout(r, 380));
      }
    } finally {
      setSimulating(false);
    }
  };

  const displayMs = isRecording ? elapsedMs : durationMs;
  const canStartRecording =
    !isRecording && status !== "completed" && status !== "processing";
  const showTabPermissionHint = canStartRecording && captureMode === "mic+tab";

  return (
    <>
      <header className="no-print sticky top-0 z-20 border-b border-border bg-surface-elevated/85 backdrop-blur-md">
        <div className="mx-auto flex min-h-[56px] max-w-[1680px] flex-wrap items-center justify-between gap-2.5 px-3 py-2 sm:px-5">
          {/* Left: Back + Status + Recording Capsule */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/meetings"
              aria-label="Back to Meetings Library"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Meetings</span>
            </Link>

            <span className="h-4 w-px bg-border" aria-hidden="true" />

            {/* Source Selector (Pre-recording) */}
            {canStartRecording && supportsTabAudio && (
              <div
                role="group"
                aria-label="Audio input source"
                className="inline-flex items-center rounded-full border border-border bg-surface p-0.5 text-xs"
              >
                <button
                  type="button"
                  aria-pressed={captureMode === "mic"}
                  onClick={() => setCaptureMode("mic")}
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 font-medium ${
                    captureMode === "mic"
                      ? "bg-surface-elevated text-ink shadow-xs"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Mic className="h-3 w-3" aria-hidden="true" />
                  <span>Mic</span>
                </button>
                <button
                  type="button"
                  aria-pressed={captureMode === "mic+tab"}
                  onClick={() => setCaptureMode("mic+tab")}
                  className={`inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 font-medium ${
                    captureMode === "mic+tab"
                      ? "bg-surface-elevated text-ink shadow-xs"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <MonitorSpeaker className="h-3 w-3" aria-hidden="true" />
                  <span>Mic + Tab</span>
                </button>
              </div>
            )}

            {/* Recording Pill */}
            <div className="flex items-center gap-1.5 rounded-full border border-border bg-surface p-1">
              {canStartRecording && (
                <button
                  type="button"
                  onClick={() => void start(captureMode)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-red-600 px-3.5 text-xs font-medium text-white hover:bg-red-700"
                >
                  {captureMode === "mic+tab" ? (
                    <MonitorSpeaker className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{captureMode === "mic+tab" ? "Record Mic + Tab" : "Record"}</span>
                </button>
              )}

              {isRecording && !isPaused && (
                <button
                  type="button"
                  onClick={async () => {
                    await pause();
                    await sendControl({ type: "pause" });
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-amber-500 px-3.5 text-xs font-medium text-slate-950 hover:bg-amber-400"
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </button>
              )}

              {isRecording && isPaused && (
                <button
                  type="button"
                  onClick={async () => {
                    await resume();
                    await sendControl({ type: "resume" });
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Resume</span>
                </button>
              )}

              {(isRecording || status === "recording" || status === "paused") && (
                <button
                  type="button"
                  onClick={() => void handleStopAndConsolidate()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-surface-elevated px-3.5 text-xs font-medium text-ink shadow-xs hover:bg-surface-hover"
                >
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Finish</span>
                </button>
              )}

              <div className="flex items-center gap-2 px-2.5 text-xs font-medium tabular-nums text-ink">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isRecording && !isPaused
                      ? isSpeechActive
                        ? "animate-pulse bg-emerald-500"
                        : "bg-red-500"
                      : status === "processing"
                      ? "animate-pulse bg-accent"
                      : "bg-ink-muted/50"
                  }`}
                  aria-hidden="true"
                />
                <span>{formatOffsetMs(displayMs)}</span>

                <MicLevelMeter
                  active={isRecording && !isPaused}
                  micLevelRef={micLevelRef}
                />
              </div>
            </div>

            {/* Active recording tab audio badge or attach button */}
            {isRecording && tabAudioActive && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent"
                title={tabAudioLabel || "Browser tab audio connected"}
              >
                <MonitorSpeaker className="h-3 w-3" aria-hidden="true" />
                <span>Tab audio</span>
                <button
                  type="button"
                  onClick={detachTabAudio}
                  aria-label="Stop tab audio capture"
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-accent/15"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            )}

            {isRecording && !tabAudioActive && supportsTabAudio && (
              <button
                type="button"
                onClick={() => void attachTabAudio()}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-border px-2.5 text-[11px] font-medium text-ink-muted hover:bg-surface-muted hover:text-ink"
              >
                <MonitorSpeaker className="h-3 w-3" aria-hidden="true" />
                <span>+ Tab audio</span>
              </button>
            )}

            <span className="hidden items-center gap-1.5 text-xs text-ink-muted md:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsConnected ? "bg-emerald-500" : "bg-amber-500"
                }`}
                aria-hidden="true"
              />
              <span>
                {wsConnected ? `Live · ${sttMode}` : "Offline"}
                {isRecording ? ` · ${vadEngine}` : ""}
              </span>
              {bufferedChunkCount > 0 && (
                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent tabular-nums">
                  {bufferedChunkCount} buffered
                </span>
              )}
            </span>
          </div>

          {/* Right: Secondary Toolbar Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            {status !== "completed" && (
              <button
                type="button"
                disabled={simulating}
                onClick={() => void handleSimulateConversation()}
                title="Stream a multi-speaker test conversation"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-50"
              >
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{simulating ? "Streaming…" : "Demo"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handlePinMoment()}
              title="Pin Moment (Cmd/Ctrl + Shift + P)"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink-muted hover:bg-surface-muted hover:text-ink"
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pin</span>
            </button>

            <button
              type="button"
              onClick={() => redactDialogRef.current?.showModal()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-red-600 hover:bg-red-500/10 dark:text-red-400"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Redact -2m</span>
            </button>

            <button
              type="button"
              onClick={onOpenExport}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-ink px-4 text-xs font-medium text-surface-elevated hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export</span>
            </button>
          </div>
        </div>

        {(showTabPermissionHint || micError || tabNotice || pinToast) && (
          <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {micError ? (
                <p role="alert" className="text-red-600 dark:text-red-400">
                  Audio capture issue: {micError}
                </p>
              ) : tabNotice ? (
                <p role="status" className="text-amber-700 dark:text-amber-300">
                  {tabNotice}
                </p>
              ) : showTabPermissionHint ? (
                <p className="text-ink-muted">
                  Browser will ask you to pick a call tab (e.g. Google Meet or Zoom). Check{" "}
                  <span className="font-medium text-ink">&ldquo;Also share tab audio&rdquo;</span> — MeetNotes ignores video and only captures audio.
                </p>
              ) : null}
            </div>
            {pinToast && (
              <span role="status" className="font-medium text-amber-600 dark:text-amber-400">
                {pinToast}
              </span>
            )}
          </div>
        )}
      </header>

      <dialog
        ref={redactDialogRef}
        {...({ closedby: "any" } as Record<string, string>)}
        aria-labelledby="redact-dialog-title"
        onClose={() => {
          if (redactDialogRef.current) {
            redactDialogRef.current.returnValue = "";
          }
        }}
        className="w-full max-w-md rounded-2xl border border-border bg-surface-elevated p-6 text-ink shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-xs"
      >
        <h1 id="redact-dialog-title" className="text-lg font-semibold tracking-[-0.01em]">
          Redact last 2 minutes?
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          Permanently removes audio, transcript segments, and unedited AI notes from the last 120 seconds. Your locked manual notes stay intact.
        </p>
        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => redactDialogRef.current?.close("cancel")}
            className="min-h-[40px] rounded-full border border-border-strong px-4 text-sm font-medium text-ink hover:bg-surface-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={redacting}
            onClick={() => void handleConfirmRedact()}
            className="min-h-[40px] rounded-full bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
          >
            {redacting ? "Redacting…" : "Redact"}
          </button>
        </div>
      </dialog>
    </>
  );
}
