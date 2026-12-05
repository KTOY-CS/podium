import {
  BODY_ACTS,
  MOODS,
  PERSONA_IDS,
  type BodyAct,
  type LiveTokenRequest,
  type Mood,
  type PersonaId,
  type PersonaReaction,
} from "../../../shared/schemas.js";
import { fetchLiveToken } from "../api.js";
import { uint8ToBase64 } from "./capture.js";

export interface LiveStageReactionPayload {
  bodyAct?: BodyAct;
  eyeContact?: boolean;
  jokeLanded?: boolean;
  reactions: PersonaReaction[];
}

export interface LiveSessionCallbacks {
  onStageReaction?: (payload: LiveStageReactionPayload) => void;
  onInputCaption?: (text: string) => void;
  onOutputCaption?: (text: string) => void;
  onSpeakingChange?: (speaking: boolean) => void;
  onInteractionStatus?: (status: "IN_PROGRESS" | "IDLE") => void;
  onFallback?: (reason: string) => void;
  onClose?: () => void;
}

export interface LiveConnectOptions {
  demoMode?: boolean;
  timeoutMs?: number;
}

const VALID_PERSONAS = new Set<string>(PERSONA_IDS);
const VALID_MOODS = new Set<string>(MOODS);
const VALID_BODY_ACTS = new Set<string>(BODY_ACTS);

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.byteLength);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(i * 2, samples[i], true);
  }
  return uint8ToBase64(bytes);
}

function parseStageReactionArgs(
  raw: Record<string, unknown>
): LiveStageReactionPayload | null {
  const rawReactions = Array.isArray(raw.reactions) ? raw.reactions : [];
  const reactions: PersonaReaction[] = [];

  for (const item of rawReactions) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const pid = typeof obj.personaId === "string" ? obj.personaId : "";
    if (!VALID_PERSONAS.has(pid)) continue;
    const moodStr = typeof obj.mood === "string" ? obj.mood : "neutral";
    const mood: Mood = VALID_MOODS.has(moodStr) ? (moodStr as Mood) : "neutral";
    const rawDelta =
      typeof obj.delta === "number" && Number.isFinite(obj.delta)
        ? Math.round(obj.delta)
        : 0;
    const delta = Math.max(-18, Math.min(18, rawDelta));
    const stageBubble =
      typeof obj.stageBubble === "string" ? obj.stageBubble.slice(0, 60) : "";
    const innerThought =
      typeof obj.innerThought === "string" ? obj.innerThought.slice(0, 140) : "";

    reactions.push({
      personaId: pid as PersonaId,
      delta,
      mood,
      stageBubble,
      innerThought,
    });
  }

  if (reactions.length === 0) return null;

  const rawAct = typeof raw.bodyAct === "string" ? raw.bodyAct : undefined;
  const bodyAct: BodyAct | undefined =
    rawAct && VALID_BODY_ACTS.has(rawAct) ? (rawAct as BodyAct) : undefined;

  return {
    bodyAct,
    eyeContact: typeof raw.eyeContact === "boolean" ? raw.eyeContact : undefined,
    jokeLanded: typeof raw.jokeLanded === "boolean" ? raw.jokeLanded : undefined,
    reactions,
  };
}

type AudioContextCtor = typeof AudioContext;

function createPlaybackContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor({ sampleRate: 24000 });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

export class LiveSession {
  private ws: WebSocket | null = null;
  private transport: "relay" | "direct" = "relay";
  private ready = false;
  private closed = false;
  private callbacks: LiveSessionCallbacks = {};

  private playbackCtx: AudioContext | null = null;
  private nextPlayTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private modelSpeaking = false;

  async connect(
    req: LiveTokenRequest,
    callbacks: LiveSessionCallbacks = {},
    opts: LiveConnectOptions = {}
  ): Promise<boolean> {
    this.close();
    this.closed = false;
    this.ready = false;
    this.callbacks = callbacks;

    const timeoutMs = opts.timeoutMs ?? 5000;

    if (opts.demoMode || typeof WebSocket === "undefined") {
      this.callbacks.onFallback?.("Live API unavailable in demo mode.");
      return false;
    }

    const deadline = Date.now() + timeoutMs;

    let tokenRes;
    try {
      tokenRes = await fetchLiveToken(req);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to obtain Live token.";
      this.callbacks.onFallback?.(msg);
      return false;
    }

    if (this.closed) return false;

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 100) {
      this.callbacks.onFallback?.("Live API timed out.");
      return false;
    }

    let wsUrl: string;
    if (tokenRes.wsRelayPath) {
      this.transport = "relay";
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      wsUrl = `${proto}//${window.location.host}${tokenRes.wsRelayPath}`;
    } else if (tokenRes.token) {
      this.transport = "direct";
      wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(
        tokenRes.token
      )}`;
    } else {
      this.callbacks.onFallback?.("No Live transport returned by server.");
      return false;
    }

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean, reason?: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (!ok) {
          this.close(false);
          if (reason) {
            this.callbacks.onFallback?.(reason);
          }
        }
        resolve(ok);
      };

      const timer = window.setTimeout(() => {
        finish(false, "Live WebSocket connection timed out after 5s.");
      }, remainingMs);

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch (err) {
        finish(
          false,
          err instanceof Error ? err.message : "WebSocket init failed."
        );
        return;
      }

      this.ws = ws;

      ws.onopen = () => {
        if (this.closed) {
          ws.close();
          return;
        }
        try {
          if (this.transport === "relay") {
            ws.send(JSON.stringify({ type: "init", ...req }));
          } else {
            ws.send(JSON.stringify({ setup: { model: tokenRes.model } }));
          }
        } catch {
          finish(false, "Failed to send Live handshake.");
        }
      };

      ws.onmessage = (ev: MessageEvent) => {
        if (this.closed) return;
        this.handleRawMessage(ev.data, () => {
          this.ready = true;
          finish(true);
        }, (errMsg) => {
          if (!settled) {
            finish(false, errMsg);
          } else {
            this.callbacks.onFallback?.(errMsg);
          }
        });
      };

      ws.onerror = () => {
        if (!settled) {
          finish(false, "Live WebSocket error.");
        }
      };

      ws.onclose = () => {
        const wasReady = this.ready;
        this.ready = false;
        this.ws = null;
        if (!settled) {
          finish(false, "Live WebSocket closed before ready.");
        } else if (wasReady && !this.closed) {
          this.callbacks.onClose?.();
        }
      };
    });
  }

  private async handleRawMessage(
    raw: unknown,
    onReady: () => void,
    onError: (msg: string) => void
  ): Promise<void> {
    let text: string;
    if (typeof raw === "string") {
      text = raw;
    } else if (raw instanceof Blob) {
      text = await raw.text();
    } else if (raw instanceof ArrayBuffer) {
      text = new TextDecoder().decode(raw);
    } else {
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }

    if (this.transport === "relay") {
      if (parsed.type === "ready") {
        onReady();
        return;
      }
      if (parsed.type === "error") {
        onError(
          typeof parsed.error === "string"
            ? parsed.error
            : "Live relay error."
        );
        return;
      }
      if (parsed.type === "serverMessage" && parsed.data && typeof parsed.data === "object") {
        this.handleServerMessage(parsed.data as Record<string, unknown>);
      }
      return;
    }

    // Direct Gemini Live BidiGenerateContent protocol
    if ("setupComplete" in parsed) {
      onReady();
      return;
    }
    this.handleServerMessage(parsed);
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    // Track interactionStatus for gemini-3.8-live-extended-thinking (Lesson 17)
    if (
      msg.interactionStatus === "IN_PROGRESS" ||
      msg.interactionStatus === "IDLE"
    ) {
      this.callbacks.onInteractionStatus?.(msg.interactionStatus);
    }

    // Handle serverContent (audio, captions, interruption)
    const serverContent = msg.serverContent as
      | Record<string, unknown>
      | undefined;
    if (serverContent) {
      if (serverContent.interrupted === true) {
        this.stopQueuedAudio();
      }

      const inputTx = serverContent.inputTranscription as
        | { text?: string }
        | undefined;
      if (inputTx?.text && inputTx.text.trim()) {
        this.callbacks.onInputCaption?.(inputTx.text);
      }

      const outputTx = serverContent.outputTranscription as
        | { text?: string }
        | undefined;
      if (outputTx?.text && outputTx.text.trim()) {
        this.callbacks.onOutputCaption?.(outputTx.text);
      }

      const modelTurn = serverContent.modelTurn as
        | { parts?: Array<Record<string, unknown>> }
        | undefined;
      if (modelTurn && Array.isArray(modelTurn.parts)) {
        for (const part of modelTurn.parts) {
          const inlineData = part.inlineData as
            | { data?: string; mimeType?: string }
            | undefined;
          if (
            inlineData?.data &&
            typeof inlineData.mimeType === "string" &&
            inlineData.mimeType.startsWith("audio/")
          ) {
            this.enqueuePcm24k(inlineData.data);
          }
        }
      }
    }

    // Handle NON_BLOCKING toolCall (emit_stage_reaction)
    const toolCall = msg.toolCall as
      | { functionCalls?: Array<Record<string, unknown>> }
      | undefined;
    if (toolCall && Array.isArray(toolCall.functionCalls)) {
      const responses: Array<Record<string, unknown>> = [];
      for (const call of toolCall.functionCalls) {
        const name = typeof call.name === "string" ? call.name : "";
        const id = typeof call.id === "string" ? call.id : undefined;
        const args =
          call.args && typeof call.args === "object"
            ? (call.args as Record<string, unknown>)
            : {};

        if (name === "emit_stage_reaction") {
          const payload = parseStageReactionArgs(args);
          if (payload) {
            this.callbacks.onStageReaction?.(payload);
          }
        }

        responses.push({
          ...(id ? { id } : {}),
          name,
          response: { ok: true },
        });
      }

      if (responses.length > 0) {
        this.sendToolResponse({ functionResponses: responses });
      }
    }
  }

  private enqueuePcm24k(base64Data: string): void {
    try {
      if (!this.playbackCtx || this.playbackCtx.state === "closed") {
        this.playbackCtx = createPlaybackContext();
        this.nextPlayTime = 0;
      }
      const ctx = this.playbackCtx;
      if (!ctx) return;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      const bytes = base64ToUint8(base64Data);
      const sampleCount = Math.floor(bytes.byteLength / 2);
      if (sampleCount === 0) return;

      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const floatSamples = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        floatSamples[i] = view.getInt16(i * 2, true) / 32768;
      }

      const buffer = ctx.createBuffer(1, sampleCount, 24000);
      buffer.copyToChannel(floatSamples, 0);

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);

      const startAt = Math.max(ctx.currentTime + 0.01, this.nextPlayTime);
      this.nextPlayTime = startAt + buffer.duration;

      this.activeSources.add(src);
      if (!this.modelSpeaking) {
        this.modelSpeaking = true;
        this.callbacks.onSpeakingChange?.(true);
      }

      src.onended = () => {
        this.activeSources.delete(src);
        if (this.activeSources.size === 0 && this.modelSpeaking) {
          this.modelSpeaking = false;
          this.callbacks.onSpeakingChange?.(false);
        }
      };

      src.start(startAt);
    } catch {
      // Ignore playback errors
    }
  }

  private stopQueuedAudio(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    if (this.modelSpeaking) {
      this.modelSpeaking = false;
      this.callbacks.onSpeakingChange?.(false);
    }
  }

  private sendToolResponse(payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      if (this.transport === "relay") {
        this.ws.send(JSON.stringify({ type: "toolResponse", payload }));
      } else {
        this.ws.send(JSON.stringify({ toolResponse: payload }));
      }
    } catch {
      // Ignore send errors
    }
  }

  /** Lesson 17: Stream 16kHz PCM audio on { audio }. */
  sendAudioPcm(pcm16k: Int16Array): void {
    if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (pcm16k.length === 0) return;
    try {
      const data = int16ToBase64(pcm16k);
      if (this.transport === "relay") {
        this.ws.send(
          JSON.stringify({
            type: "audio",
            data,
            mimeType: "audio/pcm;rate=16000",
          })
        );
      } else {
        this.ws.send(
          JSON.stringify({
            realtimeInput: {
              audio: { data, mimeType: "audio/pcm;rate=16000" },
            },
          })
        );
      }
    } catch {
      // Ignore send errors
    }
  }

  /** Lesson 17: Stream 1fps webcam JPEG frame on { video }. */
  sendVideoFrame(jpegBase64: string): void {
    if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (!jpegBase64) return;
    try {
      if (this.transport === "relay") {
        this.ws.send(
          JSON.stringify({
            type: "video",
            data: jpegBase64,
            mimeType: "image/jpeg",
          })
        );
      } else {
        this.ws.send(
          JSON.stringify({
            realtimeInput: {
              video: { data: jpegBase64, mimeType: "image/jpeg" },
            },
          })
        );
      }
    } catch {
      // Ignore send errors
    }
  }

  /** Lesson 17: Send text prompt/hint on { text }. */
  sendText(text: string): void {
    if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (!text) return;
    try {
      if (this.transport === "relay") {
        this.ws.send(JSON.stringify({ type: "text", text }));
      } else {
        this.ws.send(JSON.stringify({ realtimeInput: { text } }));
      }
    } catch {
      // Ignore send errors
    }
  }

  isConnected(): boolean {
    return this.ready && this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  close(notify = false): void {
    this.closed = true;
    this.ready = false;
    this.stopQueuedAudio();

    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      try {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close();
        }
      } catch {
        // Ignore
      }
    }

    if (this.playbackCtx) {
      this.playbackCtx.close().catch(() => {});
      this.playbackCtx = null;
    }

    if (notify) {
      this.callbacks.onClose?.();
    }
  }
}
