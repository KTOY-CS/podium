import { GoogleGenAI } from "@google/genai";

export interface InteractionOutputPart {
  type?: string;
  text?: string;
  data?: string;
  mime_type?: string;
  sample_rate?: number;
  channels?: number;
}

export interface InteractionStepLike {
  type?: string;
  content?: InteractionOutputPart[];
}

export interface InteractionResponseLike {
  id?: string;
  output_text?: string;
  output_audio?: InteractionOutputPart | null;
  outputs?: InteractionOutputPart[];
  steps?: InteractionStepLike[];
}

export interface DecisionAnswerLike {
  confidence?: number;
  probabilities?: Record<string, number>;
  score?: number;
  choice?: string;
}

export interface DecisionResponseLike {
  answers?: Record<string, DecisionAnswerLike>;
}

export interface AuthTokenLike {
  name?: string;
  expireTime?: string;
}

export interface GenAIClientLike {
  interactions: {
    create(
      params: Record<string, unknown>,
      options?: { signal?: AbortSignal }
    ): Promise<InteractionResponseLike>;
  };
  decisions?: {
    create(
      body: Record<string, unknown>,
      apiVersion?: string,
      options?: { signal?: AbortSignal }
    ): Promise<DecisionResponseLike>;
  };
  authTokens?: {
    create(params: Record<string, unknown>): Promise<AuthTokenLike>;
  };
  live?: {
    connect(params: Record<string, unknown>): Promise<unknown>;
  };
}

/**
 * Single centralized place instantiating GoogleGenAI (Lesson 20).
 */
export function createGenAIClient(
  apiKey: string,
  apiVersion = "v1beta"
): GenAIClientLike {
  const ai = new GoogleGenAI({
    apiKey,
    apiVersion: apiVersion || "v1beta",
  });

  return {
    interactions: {
      create: (params, options) =>
        ai.interactions.create(
          params as Parameters<typeof ai.interactions.create>[0],
          options
        ) as unknown as Promise<InteractionResponseLike>,
    },
    decisions: {
      create: (body, version, options) =>
        ai.decisions.create(
          {
            ...body,
            ...(version ? { api_version: version } : {}),
          } as unknown as Parameters<typeof ai.decisions.create>[0],
          options
        ) as unknown as Promise<DecisionResponseLike>,
    },
    authTokens: {
      create: (params) =>
        ai.authTokens.create(
          params as unknown as Parameters<typeof ai.authTokens.create>[0]
        ) as unknown as Promise<AuthTokenLike>,
    },
    live: {
      connect: (params) =>
        ai.live.connect(
          params as unknown as Parameters<typeof ai.live.connect>[0]
        ) as Promise<unknown>,
    },
  };
}

/**
 * Wraps raw signed 16-bit little-endian PCM bytes in a 44-byte RIFF/WAVE header.
 * Used only when TTS returns `audio/l16` instead of `audio/wav` (Lesson 13).
 */
export function pcmBytesToWav(
  pcm: Uint8Array,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.byteLength, 40);

  return Buffer.concat([header, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)]);
}
