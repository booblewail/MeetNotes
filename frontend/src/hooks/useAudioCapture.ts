"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AudioCaptureMode,
  buildDisplayMediaConstraints,
  classifyTabAudioError,
  supportsTabAudioCapture,
} from "@/lib/audioCapture";
import { useSessionStore } from "@/store/sessionStore";

interface UseAudioCaptureOptions {
  initialElapsedMs?: number;
  captureMode?: AudioCaptureMode;
  onSpeechChunk: (offsetMs: number, pcmBuffer: ArrayBuffer) => void;
}

const PRE_ROLL_CHUNKS = 4; // 400ms pre-speech ring buffer so first syllable isn't clipped
const HANGOVER_CHUNKS = 8; // 800ms hangover after speech ends
const RMS_SPEECH_THRESHOLD = 0.015;

function sanitizeTrackLabel(raw?: string): string | null {
  const cleaned = (raw || "").trim();
  if (!cleaned) return null;
  return cleaned.length > 40 ? `${cleaned.slice(0, 39)}…` : cleaned;
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}

export function useAudioCapture({
  initialElapsedMs = 0,
  captureMode: initialCaptureMode = "mic",
  onSpeechChunk,
}: UseAudioCaptureOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isSpeechActive, setIsSpeechActive] = useState(false);
  const [vadEngine, setVadEngine] = useState<"silero" | "energy">("energy");
  const [elapsedMs, setElapsedMs] = useState(initialElapsedMs);
  const [micError, setMicError] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<AudioCaptureMode>(initialCaptureMode);
  const [supportsTabAudio, setSupportsTabAudio] = useState(false);
  const [tabAudioActive, setTabAudioActive] = useState(false);
  const [tabAudioLabel, setTabAudioLabel] = useState<string | null>(null);
  const [tabNotice, setTabNotice] = useState<string | null>(null);

  const micLevelRef = useRef(0);
  const onSpeechChunkRef = useRef(onSpeechChunk);
  useEffect(() => {
    onSpeechChunkRef.current = onSpeechChunk;
  }, [onSpeechChunk]);

  useEffect(() => {
    setSupportsTabAudio(supportsTabAudioCapture(navigator));
  }, []);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const tabStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const tabSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const tabGainRef = useRef<GainNode | null>(null);
  const mixerNodeRef = useRef<GainNode | null>(null);
  const compressorNodeRef = useRef<DynamicsCompressorNode | null>(null);
  const vadDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const vadInstanceRef = useRef<{
    destroy?: () => void;
    pause?: () => void;
    start?: () => void;
  } | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tabTrackEndedCleanupRef = useRef<(() => void) | null>(null);

  const accumulatedMsRef = useRef(initialElapsedMs);
  const startedAtPerfRef = useRef<number | null>(null);
  const isPausedRef = useRef(false);
  const isRecordingRef = useRef(false);
  const isSpeechActiveRef = useRef(false);
  const sileroSpeechRef = useRef(false);
  const sileroActiveRef = useRef(false);
  const hangoverCounterRef = useRef(0);
  const preRollRef = useRef<Array<{ offsetMs: number; buf: ArrayBuffer }>>([]);

  const setDurationMs = useSessionStore((s) => s.setDurationMs);

  const updateSpeechActive = useCallback((next: boolean) => {
    if (isSpeechActiveRef.current === next) return;
    isSpeechActiveRef.current = next;
    setIsSpeechActive(next);
  }, []);

  useEffect(() => {
    if (!isRecording) {
      accumulatedMsRef.current = initialElapsedMs;
      setElapsedMs(initialElapsedMs);
    }
  }, [initialElapsedMs, isRecording]);

  const currentOffsetMs = useCallback(() => {
    if (!isRecordingRef.current || isPausedRef.current || startedAtPerfRef.current === null) {
      return accumulatedMsRef.current;
    }
    return (
      accumulatedMsRef.current +
      Math.max(0, Math.floor(performance.now() - startedAtPerfRef.current))
    );
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    try {
      wakeLockRef.current = await navigator.wakeLock.request("screen");
    } catch {
      // Wake Lock not supported or battery saver active
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
  }, []);

  const disconnectTabGraph = useCallback(() => {
    if (tabTrackEndedCleanupRef.current) {
      tabTrackEndedCleanupRef.current();
      tabTrackEndedCleanupRef.current = null;
    }
    if (tabSourceRef.current) {
      try {
        tabSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      tabSourceRef.current = null;
    }
    if (tabGainRef.current) {
      try {
        tabGainRef.current.disconnect();
      } catch {
        // ignore
      }
      tabGainRef.current = null;
    }
    stopMediaStream(tabStreamRef.current);
    tabStreamRef.current = null;
    setTabAudioActive(false);
    setTabAudioLabel(null);
  }, []);

  const connectTabStreamToMixer = useCallback(
    (tabAudioStream: MediaStream) => {
      const audioCtx = audioCtxRef.current;
      const mixer = mixerNodeRef.current;
      if (!audioCtx || !mixer) return;

      disconnectTabGraph();

      const audioTracks = tabAudioStream.getAudioTracks();
      const liveTrack = audioTracks.find((t) => t.readyState === "live") ?? audioTracks[0];
      if (!liveTrack) {
        stopMediaStream(tabAudioStream);
        return;
      }

      const tabSource = audioCtx.createMediaStreamSource(tabAudioStream);
      const tabGain = audioCtx.createGain();
      tabGain.gain.value = 0.9;
      tabSource.connect(tabGain);
      tabGain.connect(mixer);

      tabStreamRef.current = tabAudioStream;
      tabSourceRef.current = tabSource;
      tabGainRef.current = tabGain;
      setTabAudioActive(true);
      setTabAudioLabel(sanitizeTrackLabel(liveTrack.label));
      setTabNotice(null);

      const onEnded = () => {
        disconnectTabGraph();
        if (isRecordingRef.current) {
          setTabNotice("Tab audio sharing ended — still recording your microphone.");
        }
      };
      liveTrack.addEventListener("ended", onEnded);
      tabTrackEndedCleanupRef.current = () => {
        liveTrack.removeEventListener("ended", onEnded);
      };
    },
    [disconnectTabGraph]
  );

  const acquireTabAudioOnlyStream = useCallback(async (): Promise<MediaStream> => {
    if (!supportsTabAudioCapture(navigator)) {
      const err = new Error("Tab audio capture is not supported");
      err.name = "NotSupportedError";
      throw err;
    }
    const displayStream = await navigator.mediaDevices.getDisplayMedia(
      buildDisplayMediaConstraints()
    );
    // Stop and discard any browser-required video track immediately
    for (const vt of displayStream.getVideoTracks()) {
      try {
        vt.stop();
      } catch {
        // ignore
      }
      displayStream.removeTrack(vt);
    }

    const liveAudioTracks = displayStream
      .getAudioTracks()
      .filter((t) => t.readyState === "live");
    if (liveAudioTracks.length === 0) {
      stopMediaStream(displayStream);
      throw new Error("NO_AUDIO_TRACK");
    }
    return new MediaStream(liveAudioTracks);
  }, []);

  const teardownMedia = useCallback(async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (vadInstanceRef.current) {
      try {
        vadInstanceRef.current.destroy?.();
      } catch {
        // ignore
      }
      vadInstanceRef.current = null;
    }
    sileroActiveRef.current = false;
    sileroSpeechRef.current = false;
    disconnectTabGraph();

    for (const nodeRef of [
      micSourceRef,
      micGainRef,
      mixerNodeRef,
      compressorNodeRef,
      workletNodeRef,
    ]) {
      if (nodeRef.current) {
        try {
          nodeRef.current.disconnect();
        } catch {
          // ignore
        }
        nodeRef.current = null;
      }
    }
    if (vadDestRef.current) {
      stopMediaStream(vadDestRef.current.stream);
      vadDestRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    await releaseWakeLock();
    micLevelRef.current = 0;
    updateSpeechActive(false);
  }, [disconnectTabGraph, releaseWakeLock, updateSpeechActive]);

  const start = useCallback(
    async (requestedMode?: AudioCaptureMode) => {
      const effectiveMode = requestedMode ?? captureMode;
      setMicError(null);
      setTabNotice(null);

      if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setMicError(
          "Microphone capture requires a modern browser over HTTPS or localhost."
        );
        return;
      }

      let pendingTabStream: MediaStream | null = null;
      try {
        // Call getDisplayMedia FIRST directly inside the user click handler before awaiting mic
        if (effectiveMode === "mic+tab") {
          try {
            pendingTabStream = await acquireTabAudioOnlyStream();
          } catch (tabErr) {
            setMicError(classifyTabAudioError(tabErr));
            return;
          }
        }

        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = micStream;

        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        await audioCtx.audioWorklet.addModule("/audio/pcm-processor.js");

        // Explicit mono gain mixer so stereo tab audio mixes cleanly into channel 0
        const mixer = audioCtx.createGain();
        mixer.channelCount = 1;
        mixer.channelCountMode = "explicit";
        mixer.channelInterpretation = "speakers";
        mixerNodeRef.current = mixer;

        const compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.value = -3;
        compressor.knee.value = 6;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.15;
        compressorNodeRef.current = compressor;

        const micSource = audioCtx.createMediaStreamSource(micStream);
        const micGain = audioCtx.createGain();
        micGain.gain.value = 1.0;
        micSource.connect(micGain);
        micGain.connect(mixer);
        micSourceRef.current = micSource;
        micGainRef.current = micGain;

        if (pendingTabStream) {
          connectTabStreamToMixer(pendingTabStream);
          pendingTabStream = null;
        }

        mixer.connect(compressor);

        const workletNode = new AudioWorkletNode(audioCtx, "pcm-processor", {
          processorOptions: { targetSampleRate: 16000 },
        });
        const silentSink = audioCtx.createGain();
        silentSink.gain.value = 0;

        workletNode.port.onmessage = (event) => {
          if (!isRecordingRef.current || isPausedRef.current) return;
          const { pcm16, rms } = event.data as { pcm16: ArrayBuffer; rms: number };
          micLevelRef.current = Math.min(1, rms * 5);

          const offset = currentOffsetMs();
          const activeSpeech = sileroActiveRef.current
            ? sileroSpeechRef.current
            : rms >= RMS_SPEECH_THRESHOLD;

          if (activeSpeech) {
            hangoverCounterRef.current = HANGOVER_CHUNKS;
            updateSpeechActive(true);
            while (preRollRef.current.length > 0) {
              const pre = preRollRef.current.shift();
              if (pre) onSpeechChunkRef.current(pre.offsetMs, pre.buf);
            }
            onSpeechChunkRef.current(offset, pcm16);
          } else if (hangoverCounterRef.current > 0) {
            hangoverCounterRef.current -= 1;
            updateSpeechActive(true);
            onSpeechChunkRef.current(offset, pcm16);
          } else {
            updateSpeechActive(false);
            preRollRef.current.push({ offsetMs: offset, buf: pcm16 });
            if (preRollRef.current.length > PRE_ROLL_CHUNKS) {
              preRollRef.current.shift();
            }
          }
        };

        compressor.connect(workletNode);
        workletNode.connect(silentSink);
        silentSink.connect(audioCtx.destination);
        workletNodeRef.current = workletNode;

        // Mixed stream feeds Silero VAD so remote speakers in the browser tab trigger VAD too
        const vadDest = audioCtx.createMediaStreamDestination();
        compressor.connect(vadDest);
        vadDestRef.current = vadDest;

        try {
          const vadWeb = await import("@ricky0123/vad-web");
          const micVad = await vadWeb.MicVAD.new({
            stream: vadDest.stream,
            baseAssetPath: "/audio/",
            onnxWASMBasePath: "/audio/",
            onSpeechStart: () => {
              sileroSpeechRef.current = true;
              updateSpeechActive(true);
            },
            onSpeechEnd: () => {
              sileroSpeechRef.current = false;
            },
            onVADMisfire: () => {
              sileroSpeechRef.current = false;
            },
          });
          micVad.start();
          vadInstanceRef.current = micVad;
          sileroActiveRef.current = true;
          setVadEngine("silero");
        } catch {
          sileroActiveRef.current = false;
          setVadEngine("energy");
        }

        isRecordingRef.current = true;
        isPausedRef.current = false;
        startedAtPerfRef.current = performance.now();
        setIsRecording(true);
        setIsPaused(false);
        await acquireWakeLock();

        timerRef.current = setInterval(() => {
          if (isPausedRef.current) return;
          const nowMs = currentOffsetMs();
          setElapsedMs(nowMs);
          setDurationMs(nowMs);
        }, 1000);
      } catch (err) {
        stopMediaStream(pendingTabStream);
        await teardownMedia();
        setMicError(
          err instanceof Error ? err.message : "Could not access microphone"
        );
      }
    },
    [
      acquireTabAudioOnlyStream,
      acquireWakeLock,
      captureMode,
      connectTabStreamToMixer,
      currentOffsetMs,
      setDurationMs,
      teardownMedia,
      updateSpeechActive,
    ]
  );

  const attachTabAudio = useCallback(async () => {
    if (!isRecordingRef.current || !audioCtxRef.current || !mixerNodeRef.current) {
      return;
    }
    setMicError(null);
    setTabNotice(null);
    try {
      const tabStream = await acquireTabAudioOnlyStream();
      connectTabStreamToMixer(tabStream);
    } catch (err) {
      setTabNotice(classifyTabAudioError(err));
    }
  }, [acquireTabAudioOnlyStream, connectTabStreamToMixer]);

  const detachTabAudio = useCallback(() => {
    disconnectTabGraph();
    setTabNotice("Disconnected tab audio — still recording microphone.");
  }, [disconnectTabGraph]);

  const pause = useCallback(async () => {
    if (!isRecordingRef.current || isPausedRef.current) return;
    accumulatedMsRef.current = currentOffsetMs();
    startedAtPerfRef.current = null;
    isPausedRef.current = true;
    setIsPaused(true);
    setElapsedMs(accumulatedMsRef.current);
    setDurationMs(accumulatedMsRef.current);
    micLevelRef.current = 0;
    updateSpeechActive(false);
    vadInstanceRef.current?.pause?.();
    await releaseWakeLock();
  }, [currentOffsetMs, releaseWakeLock, setDurationMs, updateSpeechActive]);

  const resume = useCallback(async () => {
    if (!isRecordingRef.current || !isPausedRef.current) return;
    startedAtPerfRef.current = performance.now();
    isPausedRef.current = false;
    setIsPaused(false);
    vadInstanceRef.current?.start?.();
    await acquireWakeLock();
  }, [acquireWakeLock]);

  const stop = useCallback(async () => {
    const finalMs = currentOffsetMs();
    accumulatedMsRef.current = finalMs;
    startedAtPerfRef.current = null;
    isRecordingRef.current = false;
    isPausedRef.current = false;
    setIsRecording(false);
    setIsPaused(false);
    setElapsedMs(finalMs);
    setDurationMs(finalMs);
    await teardownMedia();
    return finalMs;
  }, [currentOffsetMs, setDurationMs, teardownMedia]);

  useEffect(() => {
    return () => {
      void teardownMedia();
    };
  }, [teardownMedia]);

  return {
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
  };
}
