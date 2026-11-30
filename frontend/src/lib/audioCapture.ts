export type AudioCaptureMode = "mic" | "mic+tab";

export interface MediaDevicesLike {
  mediaDevices?: {
    getDisplayMedia?: unknown;
  };
}

export function supportsTabAudioCapture(
  nav: MediaDevicesLike | undefined = typeof navigator !== "undefined"
    ? navigator
    : undefined
): boolean {
  return typeof nav?.mediaDevices?.getDisplayMedia === "function";
}

export function buildDisplayMediaConstraints(): DisplayMediaStreamOptions {
  return {
    video: true,
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      suppressLocalAudioPlayback: false,
    } as MediaTrackConstraints & { suppressLocalAudioPlayback?: boolean },
    preferCurrentTab: false,
    selfBrowserSurface: "exclude",
    systemAudio: "include",
    surfaceSwitching: "include",
  } as DisplayMediaStreamOptions;
}

export function classifyTabAudioError(err: unknown): string {
  const name =
    typeof err === "object" && err !== null && "name" in err
      ? String((err as { name?: unknown }).name)
      : "";
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "string"
      ? err
      : "";

  if (message === "NO_AUDIO_TRACK") {
    return "No tab audio was shared. Pick a browser tab (such as Google Meet or Zoom) and make sure 'Also share tab audio' is checked.";
  }
  if (name === "NotAllowedError" || name === "AbortError") {
    return "Tab audio capture was cancelled. Pick a meeting tab with audio enabled, or switch to Mic only.";
  }
  if (name === "NotSupportedError" || name === "TypeError") {
    return "Tab audio capture isn't supported in this browser. Switch to Mic only, or use Chrome or Edge on desktop.";
  }
  return message || "Could not capture browser tab audio.";
}
