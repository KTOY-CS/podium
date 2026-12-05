import {
  VOICE_GENDER,
  type VoiceGender,
  type VoiceName,
} from "../../../shared/schemas";

export interface SpeakOptions {
  voice?: VoiceName;
  gender?: VoiceGender;
  style?: string;
  fast?: boolean;
  fallbackPitch?: number;
  fallbackRate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  signal?: AbortSignal;
}

type AudioContextCtor = typeof AudioContext;

let playbackSeq = 0;
let activeAbort: AbortController | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeFinalize: (() => void) | null = null;
let activeCancelPlayback: (() => void) | null = null;
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== "closed") {
    return sharedAudioCtx;
  }
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Strips Gemini 3.8 TTS inline angle-bracket vocalization tags
 * (e.g. `<throat-clearing>`, `<sigh>`, `<laugh>`, `<short pause>`)
 * before sending text to browser `speechSynthesis`.
 */
export function stripVocalTags(text: string): string {
  return text
    .replace(/<[^<>]{1,40}>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanupMediaHandles(): void {
  if (activeAbort) {
    try {
      activeAbort.abort();
    } catch {
      // Ignore abort errors
    }
    activeAbort = null;
  }

  if (activeSourceNode) {
    try {
      activeSourceNode.onended = null;
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Already stopped
    }
    activeSourceNode = null;
  }

  if (activeAudioEl) {
    try {
      activeAudioEl.onplay = null;
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.pause();
      activeAudioEl.src = "";
    } catch {
      // Ignore
    }
    activeAudioEl = null;
  }

  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // Ignore
    }
    activeObjectUrl = null;
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

/** Immediately stops any active TTS or browser speechSynthesis playback. */
export function stopSpeaking(): void {
  playbackSeq += 1;
  const cancelPlayback = activeCancelPlayback;
  activeCancelPlayback = null;
  const finalize = activeFinalize;
  activeFinalize = null;
  cleanupMediaHandles();
  if (cancelPlayback) {
    try {
      cancelPlayback();
    } catch {
      // Ignore cancel error
    }
  }
  if (finalize) {
    try {
      finalize();
    } catch {
      // Ignore callback error
    }
  }
}

async function waitForVoices(timeoutMs = 600): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  const synth = window.speechSynthesis;
  const existing = synth.getVoices();
  if (existing.length > 0) return existing;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.("voiceschanged", onVoicesChanged);
      window.clearTimeout(timer);
      try {
        resolve(synth.getVoices());
      } catch {
        resolve([]);
      }
    };
    const onVoicesChanged = () => finish();
    const timer = window.setTimeout(finish, timeoutMs);
    synth.addEventListener?.("voiceschanged", onVoicesChanged);
  });
}

async function playBufferWithWebAudio(
  arrayBuffer: ArrayBuffer,
  seq: number,
  markStarted: () => void
): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    // Clone buffer because decodeAudioData detaches the ArrayBuffer
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (seq !== playbackSeq) return true;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (activeCancelPlayback === onCancel) {
          activeCancelPlayback = null;
        }
        if (activeSourceNode === source) {
          activeSourceNode = null;
        }
        resolve(ok);
      };
      const onCancel = () => done(true);
      activeCancelPlayback = onCancel;

      const source = ctx.createBufferSource();
      source.buffer = decoded;
      source.connect(ctx.destination);
      activeSourceNode = source;

      source.onended = () => done(true);

      markStarted();
      source.start(0);
    });
  } catch {
    return false;
  }
}

async function playBlobWithHtmlAudio(
  arrayBuffer: ArrayBuffer,
  mimeType: string,
  seq: number,
  markStarted: () => void
): Promise<boolean> {
  if (typeof window === "undefined" || typeof Audio === "undefined") {
    return false;
  }

  try {
    const blob = new Blob([arrayBuffer], { type: mimeType || "audio/wav" });
    const url = URL.createObjectURL(blob);
    activeObjectUrl = url;

    const audio = new Audio(url);
    activeAudioEl = audio;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (activeCancelPlayback === onCancel) {
          activeCancelPlayback = null;
        }
        if (activeAudioEl === audio) activeAudioEl = null;
        if (activeObjectUrl === url) {
          URL.revokeObjectURL(url);
          activeObjectUrl = null;
        }
        resolve(ok);
      };
      const onCancel = () => finish(true);
      activeCancelPlayback = onCancel;

      audio.onplay = () => {
        if (seq === playbackSeq) markStarted();
      };
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => finish(false));
      }
    });
  } catch {
    return false;
  }
}

const MALE_GEMINI_VOICES = new Set<VoiceName>([
  "Charon",
  "Puck",
  "Fenrir",
  "Orus",
  "Gacrux",
  "Schedar",
]);

function pickGenderMatchedVoice(
  voices: SpeechSynthesisVoice[],
  voiceName?: VoiceName,
  explicitGender?: VoiceGender
): SpeechSynthesisVoice | undefined {
  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const pool = enVoices.length > 0 ? enVoices : voices;
  if (pool.length === 0) return undefined;

  const targetGender =
    explicitGender ?? (voiceName ? VOICE_GENDER[voiceName] : undefined);
  const wantMale = targetGender === "male";
  const maleHints = [
    "guy",
    "ryan",
    "christopher",
    "mark",
    "david",
    "george",
    "daniel",
    "male",
  ];
  const femaleHints = [
    "aria",
    "jenny",
    "sonia",
    "libby",
    "samantha",
    "zira",
    "hazel",
    "female",
    "google us english",
  ];

  const hints = wantMale ? maleHints : femaleHints;
  // Prefer neural/natural online voices first if available, then local gender match
  for (const hint of hints) {
    const natural = pool.find(
      (v) =>
        v.name.toLowerCase().includes(hint) &&
        v.name.toLowerCase().includes("natural")
    );
    if (natural) return natural;
  }
  for (const hint of hints) {
    const match = pool.find((v) => v.name.toLowerCase().includes(hint));
    if (match) return match;
  }

  return pool.find((v) => v.localService) ?? pool[0];
}

async function speakWithBrowserSynthesis(
  rawText: string,
  options: SpeakOptions,
  seq: number,
  markStarted: () => void
): Promise<void> {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    return;
  }

  const cleanText = stripVocalTags(rawText);
  if (!cleanText) return;

  const voices = await waitForVoices(600);
  if (seq !== playbackSeq) return;

  await new Promise<void>((resolve) => {
    let settled = false;
    let safetyTimer: number | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (activeCancelPlayback === finish) {
        activeCancelPlayback = null;
      }
      if (safetyTimer !== undefined) {
        window.clearTimeout(safetyTimer);
      }
      resolve();
    };
    activeCancelPlayback = finish;

    try {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.pitch = options.fallbackPitch ?? 1.0;
      utterance.rate = options.fallbackRate ?? 1.0;

      const englishVoice = pickGenderMatchedVoice(voices, options.voice);
      if (englishVoice) {
        utterance.voice = englishVoice;
      }

      utterance.onstart = () => {
        if (seq === playbackSeq) markStarted();
      };
      utterance.onend = () => finish();
      utterance.onerror = () => finish();

      // Safety fallback in case a browser drops speechSynthesis events
      const estimatedMs = Math.max(4000, cleanText.length * 110 + 3000);
      safetyTimer = window.setTimeout(finish, estimatedMs);

      window.speechSynthesis.speak(utterance);
      // Ensure onStart is still observed if the browser skips onstart
      window.setTimeout(() => {
        if (!settled && seq === playbackSeq) {
          markStarted();
        }
      }, 150);
    } catch {
      finish();
    }
  });
}

/**
 * Speaks text via `/api/tts` (Gemini 3.8 Expressive TTS) and falls back cleanly
 * to browser `speechSynthesis` on 204 or any error. Never rejects.
 */
export async function speak(
  text: string,
  options: SpeakOptions = {}
): Promise<void> {
  stopSpeaking();

  const mySeq = playbackSeq;
  let started = false;
  let ended = false;

  const markStarted = () => {
    if (started || ended || mySeq !== playbackSeq) return;
    started = true;
    try {
      options.onStart?.();
    } catch {
      // Ignore callback error
    }
  };

  const markEnded = () => {
    if (ended) return;
    ended = true;
    if (activeFinalize === markEnded) {
      activeFinalize = null;
    }
    try {
      options.onEnd?.();
    } catch {
      // Ignore callback error
    }
  };

  activeFinalize = markEnded;

  const onExternalAbort = () => {
    if (mySeq === playbackSeq) {
      stopSpeaking();
    }
  };
  if (options.signal) {
    if (options.signal.aborted) {
      markEnded();
      return;
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    if (!text || !text.trim()) {
      markEnded();
      return;
    }

    const controller = new AbortController();
    activeAbort = controller;

    let playedViaServer = false;

    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          voice: options.voice ?? "Kore",
          style: options.style ?? "natural, clear speaking voice",
          fast: Boolean(options.fast),
        }),
        signal: controller.signal,
      });

      if (mySeq !== playbackSeq) {
        markEnded();
        return;
      }

      if (response.ok && response.status !== 204) {
        const mimeType = response.headers.get("content-type") ?? "audio/wav";
        const arrayBuffer = await response.arrayBuffer();

        if (mySeq !== playbackSeq) {
          markEnded();
          return;
        }

        if (arrayBuffer.byteLength > 0) {
          playedViaServer = await playBufferWithWebAudio(
            arrayBuffer,
            mySeq,
            markStarted
          );
          if (!playedViaServer && mySeq === playbackSeq) {
            playedViaServer = await playBlobWithHtmlAudio(
              arrayBuffer,
              mimeType,
              mySeq,
              markStarted
            );
          }
        }
      }
    } catch {
      // Network, timeout, or abort — fall through to browser synthesis if still active
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }

    if (!playedViaServer && mySeq === playbackSeq) {
      await speakWithBrowserSynthesis(text, options, mySeq, markStarted);
    }
  } catch {
    // speak() must never reject
  } finally {
    options.signal?.removeEventListener("abort", onExternalAbort);
    markEnded();
  }
}
