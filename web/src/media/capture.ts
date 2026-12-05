import {
  DB_FLOOR,
  VoiceActivity,
  concatInt16,
  downsample,
  encodeWav,
  floatToInt16,
  rms,
  rollingDynamicRangeDb,
  toDb,
} from "../../../shared/audio.js";
import type { MotionSummary, PauseInterval } from "../../../shared/schemas.js";
import {
  MotionActivity,
  VISION_GRID_HEIGHT,
  VISION_GRID_SIZE,
  VISION_GRID_WIDTH,
} from "../../../shared/vision.js";

const TARGET_SAMPLE_RATE = 16000;
const WINDOW_SEC = 4;
const WINDOW_SAMPLES = TARGET_SAMPLE_RATE * WINDOW_SEC;
const MIN_TAIL_SEC = 0.5;
const MIN_TAIL_SAMPLES = Math.round(TARGET_SAMPLE_RATE * MIN_TAIL_SEC);
const MAX_FULL_WAV_SEC = 480; // 8 minutes

const STRIP_FRAME_WIDTH = 240;
const STRIP_FRAME_HEIGHT = 180;
const STRIP_WIDTH = STRIP_FRAME_WIDTH * 3; // 720
const STRIP_HEIGHT = STRIP_FRAME_HEIGHT; // 180
const STRIP_OFFSETS_SEC = [0.8, 2.0, 3.2] as const;

const WORKLET_CODE = `
class PodiumPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(1024);
    this.pos = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let i = 0;
    while (i < ch.length) {
      const take = Math.min(ch.length - i, 1024 - this.pos);
      this.buf.set(ch.subarray(i, i + take), this.pos);
      this.pos += take;
      i += take;
      if (this.pos >= 1024) {
        const out = this.buf;
        this.port.postMessage(out, [out.buffer]);
        this.buf = new Float32Array(1024);
        this.pos = 0;
      }
    }
    return true;
  }
}
registerProcessor("podium-pcm-processor", PodiumPcmProcessor);
`;

/** Lesson 1: Chunk Uint8Array -> base64 so String.fromCharCode never overflows the call stack. */
export function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

export interface CapturedWindow {
  audioBase64: string;
  frameStripBase64?: string;
  motionSummary?: MotionSummary;
  startSec: number;
  endSec: number;
}

export interface PhaseSummary {
  speechWavBase64?: string;
  durationSec: number;
  speakingSec: number;
  pauses: PauseInterval[];
  vocalDynamicRangeDb: number;
}

export interface LiveMotionState {
  motionEnergy: number;
  frozenSec: number;
  leanIn: boolean;
  offFrame: boolean;
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor {
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) {
    throw new Error("Web Audio API is not supported in this browser.");
  }
  return Ctor;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const targetRatio = dw / dh;
  const sourceRatio = vw / vh;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;
  if (sourceRatio > targetRatio) {
    sw = vh * targetRatio;
    sx = (vw - sw) / 2;
  } else {
    sh = vw / targetRatio;
    sy = (vh - sh) / 2;
  }
  ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
}

export class Capture {
  private stream: MediaStream | null = null;
  private videoActive = false;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;

  private hiddenVideo: HTMLVideoElement | null = null;
  private previewVideo: HTMLVideoElement | null = null;
  private lumaCanvas: HTMLCanvasElement | null = null;
  private lumaCtx: CanvasRenderingContext2D | null = null;
  private stripCanvas: HTMLCanvasElement | null = null;
  private stripCtx: CanvasRenderingContext2D | null = null;
  private motionTimer: number | null = null;

  private motion = new MotionActivity();
  private lastMotion: LiveMotionState = {
    motionEnergy: 0,
    frozenSec: 0,
    leanIn: false,
    offFrame: false,
  };

  private vad = new VoiceActivity();
  private ambientDbSamples: number[] = [];
  private currentDb = DB_FLOOR;
  private speakingDbs: number[] = [];
  private recentPeakDb: number | undefined;
  private lastSpeakingDb: number | undefined;
  private pendingClosedPauseSec: number | undefined;

  private phaseActive = false;
  private phaseSamples16k = 0;
  private phaseChunks16k: Int16Array[] = [];
  private windowChunks16k: Int16Array[] = [];
  private windowSamples16k = 0;
  private windowStartSec = 0;
  private stripCapturedSlots: [boolean, boolean, boolean] = [
    false,
    false,
    false,
  ];
  private onWindowCb: ((win: CapturedWindow) => void) | null = null;
  private pcmListener: ((pcm16k: Int16Array) => void) | null = null;

  private mediaRecorder: MediaRecorder | null = null;
  private recordedBlobs: Blob[] = [];
  private recorderStopPromise: Promise<Blob | null> | null = null;
  private closed = false;

  async open(
    withVideo: boolean,
    deviceIds?: { audioDeviceId?: string; videoDeviceId?: string }
  ): Promise<{ hasVideo: boolean; stream: MediaStream }> {
    this.closed = false;

    // Lesson 3: Disable aggressive browser noiseSuppression so quiet "um"/"uh" survive
    const buildAudioConstraints = (exact: boolean): MediaTrackConstraints => ({
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: true,
      ...(deviceIds?.audioDeviceId
        ? {
            deviceId: exact
              ? { exact: deviceIds.audioDeviceId }
              : { ideal: deviceIds.audioDeviceId },
          }
        : {}),
    });

    const buildVideoConstraints = (exact: boolean): MediaTrackConstraints => ({
      width: { ideal: 640 },
      height: { ideal: 480 },
      ...(deviceIds?.videoDeviceId
        ? {
            deviceId: exact
              ? { exact: deviceIds.videoDeviceId }
              : { ideal: deviceIds.videoDeviceId },
          }
        : { facingMode: "user" }),
    });

    let stream: MediaStream;
    let hasVideo = false;

    if (withVideo) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(true),
          video: buildVideoConstraints(true),
        });
        hasVideo = stream.getVideoTracks().length > 0;
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name === "OverconstrainedError") {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: buildAudioConstraints(false),
              video: buildVideoConstraints(false),
            });
            hasVideo = stream.getVideoTracks().length > 0;
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: buildAudioConstraints(false),
              video: false,
            });
            hasVideo = false;
          }
        } else if (name === "NotFoundError" || name === "NotReadableError") {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: buildAudioConstraints(false),
            video: false,
          });
          hasVideo = false;
        } else {
          throw err;
        }
      }
    } else {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(true),
          video: false,
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name === "OverconstrainedError") {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: buildAudioConstraints(false),
            video: false,
          });
        } else {
          throw err;
        }
      }
    }

    this.stream = stream;
    this.videoActive = hasVideo;

    const AudioCtx = getAudioContextCtor();
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    this.audioCtx = ctx;

    const source = ctx.createMediaStreamSource(stream);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    silentGain.connect(ctx.destination);
    this.sourceNode = source;
    this.silentGain = silentGain;

    let workletReady = false;
    if (ctx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
      try {
        const blob = new Blob([WORKLET_CODE], {
          type: "application/javascript",
        });
        const url = URL.createObjectURL(blob);
        try {
          await ctx.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        const node = new AudioWorkletNode(ctx, "podium-pcm-processor", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
        });
        node.port.onmessage = (ev: MessageEvent<Float32Array>) => {
          if (ev.data && ev.data.length > 0) {
            this.handleAudioFrame(ev.data);
          }
        };
        source.connect(node);
        node.connect(silentGain);
        this.workletNode = node;
        workletReady = true;
      } catch {
        workletReady = false;
      }
    }

    if (!workletReady) {
      // Fallback: ScriptProcessorNode (1024-sample frames)
      const sp = ctx.createScriptProcessor(1024, 1, 1);
      sp.onaudioprocess = (ev: AudioProcessingEvent) => {
        const input = ev.inputBuffer.getChannelData(0);
        if (input && input.length > 0) {
          this.handleAudioFrame(new Float32Array(input));
        }
      };
      source.connect(sp);
      sp.connect(silentGain);
      this.scriptNode = sp;
    }

    if (hasVideo) {
      this.setupVideoPipeline(stream);
    }

    return { hasVideo, stream };
  }

  /** Ensure AudioContext is running after a user gesture (prevents silent mic on autoplay block). */
  async resumeAudio(): Promise<void> {
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      try {
        await this.audioCtx.resume();
      } catch {
        // Ignore
      }
    }
    const activeVideo = this.getActiveVideo();
    if (activeVideo && activeVideo.paused) {
      activeVideo.play().catch(() => {});
    }
  }

  /** Prefer sampling from the mounted live preview <video> so Chromium always decodes frames. */
  setPreviewVideo(el: HTMLVideoElement | null): void {
    this.previewVideo = el;
    if (el && this.stream && this.videoActive) {
      if (el.srcObject !== this.stream) {
        el.srcObject = this.stream;
      }
      el.onloadedmetadata = () => {
        el.play().catch(() => {});
      };
      el.play().catch(() => {});
    }
  }

  private getActiveVideo(): HTMLVideoElement | null {
    if (
      this.previewVideo &&
      this.previewVideo.readyState >= 2 &&
      this.previewVideo.videoWidth > 0
    ) {
      return this.previewVideo;
    }
    return this.hiddenVideo;
  }

  getActiveTrackLabels(): { audioLabel: string; videoLabel: string } {
    const audioTrack = this.stream?.getAudioTracks()[0];
    const videoTrack = this.stream?.getVideoTracks()[0];
    return {
      audioLabel: audioTrack?.label || "",
      videoLabel: videoTrack?.label || "",
    };
  }

  private setupVideoPipeline(stream: MediaStream): void {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    // Attach offscreen (1x1, opacity 0.001) so Chromium on Windows actively decodes webcam frames
    video.style.position = "fixed";
    video.style.width = "1px";
    video.style.height = "1px";
    video.style.opacity = "0.001";
    video.style.pointerEvents = "none";
    video.style.left = "-9999px";
    video.style.top = "0";
    video.setAttribute("aria-hidden", "true");
    document.body.appendChild(video);
    video.srcObject = stream;
    video.onloadedmetadata = () => {
      video.play().catch(() => {});
    };
    video.play().catch(() => {});
    this.hiddenVideo = video;

    const lumaCanvas = document.createElement("canvas");
    lumaCanvas.width = VISION_GRID_WIDTH;
    lumaCanvas.height = VISION_GRID_HEIGHT;
    this.lumaCanvas = lumaCanvas;
    this.lumaCtx = lumaCanvas.getContext("2d", { willReadFrequently: true });

    const stripCanvas = document.createElement("canvas");
    stripCanvas.width = STRIP_WIDTH;
    stripCanvas.height = STRIP_HEIGHT;
    this.stripCanvas = stripCanvas;
    this.stripCtx = stripCanvas.getContext("2d");

    this.motion = new MotionActivity();

    // Sample 32x24 grayscale luma at 4 Hz (250 ms)
    this.motionTimer = window.setInterval(() => {
      this.sampleMotionFrame();
    }, 250);
  }

  private sampleMotionFrame(): void {
    const video = this.getActiveVideo();
    if (
      this.closed ||
      !this.videoActive ||
      !video ||
      !this.lumaCtx ||
      video.readyState < 2 ||
      video.videoWidth === 0
    ) {
      return;
    }

    drawCover(
      this.lumaCtx,
      video,
      0,
      0,
      VISION_GRID_WIDTH,
      VISION_GRID_HEIGHT
    );
    const img = this.lumaCtx.getImageData(
      0,
      0,
      VISION_GRID_WIDTH,
      VISION_GRID_HEIGHT
    );
    const data = img.data;
    const luma = new Uint8Array(VISION_GRID_SIZE);
    for (let i = 0, p = 0; i < VISION_GRID_SIZE; i++, p += 4) {
      luma[i] = Math.round(
        0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
      );
    }

    const timeMs = this.phaseActive
      ? this.getPhaseElapsedSec() * 1000
      : performance.now();
    const res = this.motion.update(luma, timeMs);
    this.lastMotion = {
      motionEnergy: res.motionEnergy,
      frozenSec: res.consecutiveFrozenSec,
      leanIn: res.leanIn,
      offFrame: res.offFrame,
    };
  }

  private captureStripSlot(slotIndex: 0 | 1 | 2): void {
    const video = this.getActiveVideo();
    if (
      !this.videoActive ||
      !video ||
      !this.stripCtx ||
      video.readyState < 2 ||
      video.videoWidth === 0
    ) {
      return;
    }
    drawCover(
      this.stripCtx,
      video,
      slotIndex * STRIP_FRAME_WIDTH,
      0,
      STRIP_FRAME_WIDTH,
      STRIP_FRAME_HEIGHT
    );
    this.stripCapturedSlots[slotIndex] = true;
  }

  private encodeStripIfReady(): string | undefined {
    if (!this.videoActive || !this.stripCanvas || !this.stripCtx) {
      return undefined;
    }
    // Fill any uncaptured slots (e.g., short tail window) with current frame
    for (let i = 0; i < 3; i++) {
      if (!this.stripCapturedSlots[i]) {
        this.captureStripSlot(i as 0 | 1 | 2);
      }
    }
    if (
      !this.stripCapturedSlots[0] &&
      !this.stripCapturedSlots[1] &&
      !this.stripCapturedSlots[2]
    ) {
      return undefined;
    }
    try {
      const dataUrl = this.stripCanvas.toDataURL("image/jpeg", 0.72);
      const comma = dataUrl.indexOf(",");
      return comma >= 0 ? dataUrl.slice(comma + 1) : undefined;
    } catch {
      return undefined;
    }
  }

  private resetStripSlots(): void {
    this.stripCapturedSlots = [false, false, false];
    if (this.stripCtx) {
      this.stripCtx.fillStyle = "#0F1226";
      this.stripCtx.fillRect(0, 0, STRIP_WIDTH, STRIP_HEIGHT);
    }
  }

  private handleAudioFrame(samples: Float32Array): void {
    if (this.closed || !this.audioCtx) return;

    const frameDb = toDb(rms(samples));
    this.currentDb = frameDb;

    if (!this.phaseActive) {
      // Collect ambient noise floor samples during countdown
      if (Number.isFinite(frameDb) && frameDb > DB_FLOOR) {
        this.ambientDbSamples.push(frameDb);
        if (this.ambientDbSamples.length > 120) {
          this.ambientDbSamples.shift();
        }
      }
      return;
    }

    const down = downsample(samples, this.audioCtx.sampleRate, TARGET_SAMPLE_RATE);
    if (down.length === 0) return;

    const pcm16 = floatToInt16(down);
    if (this.pcmListener) {
      try {
        this.pcmListener(pcm16);
      } catch {
        // Ignore listener errors
      }
    }

    this.phaseChunks16k.push(pcm16);
    this.windowChunks16k.push(pcm16);
    this.phaseSamples16k += pcm16.length;
    this.windowSamples16k += pcm16.length;

    const elapsedSec = this.phaseSamples16k / TARGET_SAMPLE_RATE;
    const vadFrame = this.vad.update(frameDb, elapsedSec * 1000);

    if (vadFrame.speaking) {
      this.speakingDbs.push(frameDb);
      this.lastSpeakingDb = frameDb;
      if (this.recentPeakDb === undefined || frameDb > this.recentPeakDb) {
        this.recentPeakDb = frameDb;
      }
    } else {
      this.lastSpeakingDb = undefined;
    }

    if (vadFrame.closedPause) {
      this.pendingClosedPauseSec = vadFrame.closedPause.durationSec;
    }

    // Check storyboard strip capture offsets (t+1s, t+3s, t+5s inside current 6s window)
    if (this.videoActive) {
      const inWindowSec = this.windowSamples16k / TARGET_SAMPLE_RATE;
      for (let i = 0; i < STRIP_OFFSETS_SEC.length; i++) {
        if (!this.stripCapturedSlots[i] && inWindowSec >= STRIP_OFFSETS_SEC[i]) {
          this.captureStripSlot(i as 0 | 1 | 2);
        }
      }
    }

    // Cut 6-second window strictly on the audio sample clock
    if (this.windowSamples16k >= WINDOW_SAMPLES) {
      this.emitCurrentWindow(elapsedSec);
    }
  }

  private emitCurrentWindow(endSec: number): void {
    const merged = concatInt16(this.windowChunks16k);
    const startSec = this.windowStartSec;

    this.windowChunks16k = [];
    this.windowSamples16k = 0;
    this.windowStartSec = endSec;

    if (merged.length < MIN_TAIL_SAMPLES) {
      this.resetStripSlots();
      return;
    }

    const wavBytes = encodeWav(merged, TARGET_SAMPLE_RATE, 1);
    const audioBase64 = uint8ToBase64(wavBytes);
    const frameStripBase64 = this.encodeStripIfReady();
    const motionSummary = this.videoActive
      ? this.motion.summarizeWindow(true)
      : undefined;

    this.resetStripSlots();

    if (this.onWindowCb) {
      this.onWindowCb({
        audioBase64,
        frameStripBase64,
        motionSummary,
        startSec: Math.round(startSec * 100) / 100,
        endSec: Math.round(endSec * 100) / 100,
      });
    }
  }

  /** Lesson 4: Seed VoiceActivity noise floor from countdown ambient readings. */
  seedNoiseFloor(overrideDb?: number): void {
    if (overrideDb !== undefined && Number.isFinite(overrideDb)) {
      this.vad.seedFloor(overrideDb);
      return;
    }
    if (this.ambientDbSamples.length === 0) return;
    const sorted = [...this.ambientDbSamples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.vad.seedFloor(median);
  }

  startPhase(
    recordVideo: boolean,
    onWindow?: (win: CapturedWindow) => void
  ): void {
    this.vad = new VoiceActivity();
    this.seedNoiseFloor();

    this.phaseSamples16k = 0;
    this.phaseChunks16k = [];
    this.windowChunks16k = [];
    this.windowSamples16k = 0;
    this.windowStartSec = 0;
    this.speakingDbs = [];
    this.recentPeakDb = undefined;
    this.lastSpeakingDb = undefined;
    this.pendingClosedPauseSec = undefined;
    this.onWindowCb = onWindow ?? null;

    if (this.videoActive) {
      this.motion.summarizeWindow(true);
      this.resetStripSlots();
    }

    if (recordVideo && this.stream && typeof MediaRecorder !== "undefined") {
      this.startMediaRecorder(this.stream);
    }

    this.phaseActive = true;
  }

  private startMediaRecorder(stream: MediaStream): void {
    try {
      const candidates = this.videoActive
        ? [
            "video/webm;codecs=vp9,opus",
            "video/webm;codecs=vp8,opus",
            "video/webm",
          ]
        : ["audio/webm;codecs=opus", "audio/webm"];

      const mimeType = candidates.find(
        (m) =>
          typeof MediaRecorder.isTypeSupported === "function" &&
          MediaRecorder.isTypeSupported(m)
      );

      this.recordedBlobs = [];
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          this.recordedBlobs.push(ev.data);
        }
      };

      this.mediaRecorder = recorder;
      this.recorderStopPromise = null;
      recorder.start(1000);
    } catch {
      this.mediaRecorder = null;
    }
  }

  endPhase(): PhaseSummary {
    const durationSec =
      Math.round((this.phaseSamples16k / TARGET_SAMPLE_RATE) * 100) / 100;

    if (this.phaseActive && this.windowSamples16k >= MIN_TAIL_SAMPLES) {
      this.emitCurrentWindow(durationSec);
    }

    this.phaseActive = false;
    this.onWindowCb = null;

    const pauses = this.vad.finish(durationSec * 1000);
    const speakingSec = Math.round(this.vad.getSpeakingSec() * 100) / 100;
    const vocalDynamicRangeDb = rollingDynamicRangeDb(this.speakingDbs);

    let speechWavBase64: string | undefined;
    if (
      durationSec > 0 &&
      durationSec <= MAX_FULL_WAV_SEC &&
      this.phaseChunks16k.length > 0
    ) {
      const allSamples = concatInt16(this.phaseChunks16k);
      if (allSamples.length > 0) {
        const wav = encodeWav(allSamples, TARGET_SAMPLE_RATE, 1);
        speechWavBase64 = uint8ToBase64(wav);
      }
    }

    return {
      speechWavBase64,
      durationSec,
      speakingSec,
      pauses,
      vocalDynamicRangeDb,
    };
  }

  stopRecording(): Promise<Blob | null> {
    if (!this.mediaRecorder) {
      if (this.recordedBlobs.length > 0) {
        const type = this.videoActive ? "video/webm" : "audio/webm";
        return Promise.resolve(new Blob(this.recordedBlobs, { type }));
      }
      return Promise.resolve(null);
    }

    if (this.recorderStopPromise) {
      return this.recorderStopPromise;
    }

    const recorder = this.mediaRecorder;
    if (recorder.state === "inactive") {
      this.mediaRecorder = null;
      if (this.recordedBlobs.length === 0) return Promise.resolve(null);
      const type =
        recorder.mimeType || (this.videoActive ? "video/webm" : "audio/webm");
      return Promise.resolve(new Blob(this.recordedBlobs, { type }));
    }

    this.recorderStopPromise = new Promise<Blob | null>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        this.mediaRecorder = null;
        if (this.recordedBlobs.length === 0) {
          resolve(null);
          return;
        }
        const type =
          recorder.mimeType || (this.videoActive ? "video/webm" : "audio/webm");
        resolve(new Blob(this.recordedBlobs, { type }));
      };

      const safety = window.setTimeout(done, 2500);
      recorder.onstop = () => {
        window.clearTimeout(safety);
        done();
      };
      recorder.onerror = () => {
        window.clearTimeout(safety);
        done();
      };

      try {
        recorder.stop();
      } catch {
        window.clearTimeout(safety);
        done();
      }
    });

    return this.recorderStopPromise;
  }

  setPcmListener(listener: ((pcm16k: Int16Array) => void) | null): void {
    this.pcmListener = listener;
  }

  /** Captures a single JPEG frame (base64 without prefix) for LiveSession 1fps video streaming. */
  captureSingleJpegBase64(
    width = 320,
    height = 240,
    quality = 0.65
  ): string | null {
    const video = this.getActiveVideo();
    if (
      !this.videoActive ||
      !video ||
      video.readyState < 2 ||
      video.videoWidth === 0
    ) {
      return null;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      drawCover(ctx, video, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      const comma = dataUrl.indexOf(",");
      return comma >= 0 ? dataUrl.slice(comma + 1) : null;
    } catch {
      return null;
    }
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  hasVideo(): boolean {
    return this.videoActive;
  }

  getPhaseElapsedSec(): number {
    return this.phaseSamples16k / TARGET_SAMPLE_RATE;
  }

  getCurrentDb(): number {
    return this.currentDb;
  }

  /** Normalized 0..1 audio meter for stage UI. */
  getAudioLevel(): number {
    if (!Number.isFinite(this.currentDb) || this.currentDb <= -65) return 0;
    return Math.max(0, Math.min(1, (this.currentDb + 65) / 55));
  }

  getSpeakingDb(): number | undefined {
    return this.lastSpeakingDb;
  }

  getRecentPeakDb(): number | undefined {
    const val = this.recentPeakDb;
    return val;
  }

  getCurrentPauseSec(): number {
    if (!this.phaseActive) return 0;
    return this.vad.getCurrentPauseMs(this.getPhaseElapsedSec() * 1000) / 1000;
  }

  consumeRecentPauseSec(): number | undefined {
    const val = this.pendingClosedPauseSec;
    this.pendingClosedPauseSec = undefined;
    if (val !== undefined) {
      this.recentPeakDb = undefined;
    }
    return val;
  }

  getSpeakingSec(): number {
    return this.vad.getSpeakingSec();
  }

  getPauses(): PauseInterval[] {
    return this.vad.getPauses();
  }

  getVocalDynamicRangeDb(): number {
    return rollingDynamicRangeDb(this.speakingDbs);
  }

  getMotionState(): LiveMotionState {
    return { ...this.lastMotion };
  }

  close(): void {
    this.closed = true;
    this.phaseActive = false;
    this.onWindowCb = null;
    this.pcmListener = null;

    if (this.motionTimer !== null) {
      window.clearInterval(this.motionTimer);
      this.motionTimer = null;
    }

    if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
      try {
        this.mediaRecorder.stop();
      } catch {
        // Ignore
      }
    }
    this.mediaRecorder = null;

    try {
      this.workletNode?.disconnect();
    } catch {
      // Ignore
    }
    try {
      this.scriptNode?.disconnect();
    } catch {
      // Ignore
    }
    try {
      this.sourceNode?.disconnect();
    } catch {
      // Ignore
    }
    try {
      this.silentGain?.disconnect();
    } catch {
      // Ignore
    }
    this.workletNode = null;
    this.scriptNode = null;
    this.sourceNode = null;
    this.silentGain = null;

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    if (this.hiddenVideo) {
      this.hiddenVideo.pause();
      this.hiddenVideo.srcObject = null;
      this.hiddenVideo.remove();
      this.hiddenVideo = null;
    }
    this.previewVideo = null;

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      this.stream = null;
    }
  }
}
