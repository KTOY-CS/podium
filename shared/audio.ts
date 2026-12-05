import type { PauseInterval } from "./schemas.js";

export const DB_FLOOR = -120;

export function rms(samples: ArrayLike<number>): number {
  const len = samples.length;
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / len);
}

export function toDb(amplitude: number, floorDb: number = DB_FLOOR): number {
  if (!Number.isFinite(amplitude) || amplitude <= 0) return floorDb;
  const db = 20 * Math.log10(amplitude);
  if (!Number.isFinite(db)) return floorDb;
  return Math.max(floorDb, db);
}

export function downsample(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (!Number.isFinite(fromRate) || !Number.isFinite(toRate) || fromRate <= 0 || toRate <= 0) {
    throw new Error(`Invalid sample rates: fromRate=${fromRate}, toRate=${toRate}`);
  }
  if (toRate > fromRate) {
    throw new Error(`Cannot upsample from ${fromRate}Hz to ${toRate}Hz`);
  }
  if (samples.length === 0) return new Float32Array(0);
  if (toRate === fromRate) return new Float32Array(samples);

  const ratio = fromRate / toRate;
  const outLength = Math.floor(samples.length / ratio);
  const out = new Float32Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    const count = Math.max(1, end - start);
    let sum = 0;
    for (let j = start; j < start + count && j < samples.length; j++) {
      sum += samples[j];
    }
    out[i] = sum / count;
  }
  return out;
}

export function floatToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export function concatInt16(chunks: readonly Int16Array[]): Int16Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
  }
  const out = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function pcmBytesToWav(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Uint8Array {
  const dataLength = pcmBytes.byteLength;
  const out = new Uint8Array(44 + dataLength);
  const view = new DataView(out.buffer);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataLength, true);

  out.set(pcmBytes, 44);
  return out;
}

export function encodeWav(
  samples: Int16Array,
  sampleRate = 16000,
  numChannels = 1
): Uint8Array {
  const dataLength = samples.length * 2;
  const pcmBytes = new Uint8Array(dataLength);
  const view = new DataView(pcmBytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(i * 2, samples[i], true);
  }
  return pcmBytesToWav(pcmBytes, sampleRate, numChannels, 16);
}

export function wordsPerMinute(words: number, speakingSec: number): number {
  if (!Number.isFinite(words) || !Number.isFinite(speakingSec)) return 0;
  if (speakingSec < 5 || words <= 0) return 0;
  return Math.round((words / speakingSec) * 60);
}

export function rollingDynamicRangeDb(speakingDbs: readonly number[]): number {
  const valid = speakingDbs
    .filter((v) => Number.isFinite(v) && v > DB_FLOOR)
    .sort((a, b) => a - b);
  if (valid.length < 2) return 0;

  const p10Idx = Math.floor((valid.length - 1) * 0.1);
  const p90Idx = Math.floor((valid.length - 1) * 0.9);
  const range = valid[p90Idx] - valid[p10Idx];
  return Math.max(0, Math.round(range * 10) / 10);
}

export interface VoiceActivityOptions {
  thresholdAboveFloorDb?: number;
  minPauseMs?: number;
  warmupMs?: number;
  minSpeechDb?: number;
}

export interface VoiceActivityFrame {
  speaking: boolean;
  noiseFloorDb: number;
  currentPauseMs: number;
  closedPause: PauseInterval | null;
}

export class VoiceActivity {
  private readonly thresholdAboveFloorDb: number;
  private readonly minPauseMs: number;
  private readonly warmupMs: number;
  private readonly minSpeechDb: number;

  private noiseFloorDb: number | null = null;
  private seeded = false;
  private startMs: number | null = null;
  private lastTimeMs: number | null = null;
  private firstSpeechMs: number | null = null;
  private silenceStartMs: number | null = null;
  private speakingMs = 0;
  private speaking = false;
  private readonly pauses: PauseInterval[] = [];

  constructor(options: VoiceActivityOptions = {}) {
    this.thresholdAboveFloorDb = options.thresholdAboveFloorDb ?? 10;
    this.minPauseMs = options.minPauseMs ?? 1500;
    this.warmupMs = options.warmupMs ?? 400;
    this.minSpeechDb = options.minSpeechDb ?? -90;
  }

  seedFloor(db: number): void {
    if (!Number.isFinite(db)) return;
    this.noiseFloorDb = db;
    this.seeded = true;
  }

  getNoiseFloorDb(): number | null {
    return this.noiseFloorDb;
  }

  getFirstSpeechMs(): number | null {
    return this.firstSpeechMs;
  }

  getSpeakingSec(): number {
    return this.speakingMs / 1000;
  }

  getPauses(): PauseInterval[] {
    return this.pauses.map((p) => ({ ...p }));
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  getCurrentPauseMs(nowMs: number): number {
    if (this.firstSpeechMs === null || this.silenceStartMs === null) return 0;
    return Math.max(0, nowMs - this.silenceStartMs);
  }

  update(db: number, timeMs: number): VoiceActivityFrame {
    const safeDb = Number.isFinite(db) ? db : DB_FLOOR;
    if (this.startMs === null) {
      this.startMs = timeMs;
    }
    const dtMs =
      this.lastTimeMs !== null ? Math.max(0, timeMs - this.lastTimeMs) : 0;
    this.lastTimeMs = timeMs;

    if (this.noiseFloorDb === null) {
      this.noiseFloorDb = safeDb;
    }

    const elapsedFromStart = timeMs - this.startMs;
    if (!this.seeded && elapsedFromStart < this.warmupMs) {
      this.adaptFloor(safeDb, 0.15, 0.05);
      this.speaking = false;
      return {
        speaking: false,
        noiseFloorDb: this.noiseFloorDb,
        currentPauseMs: 0,
        closedPause: null,
      };
    }

    const threshold = this.noiseFloorDb + this.thresholdAboveFloorDb;
    const isNowSpeaking = safeDb >= threshold && safeDb > this.minSpeechDb;
    let closedPause: PauseInterval | null = null;

    if (isNowSpeaking) {
      if (this.firstSpeechMs === null) {
        this.firstSpeechMs = timeMs;
      }
      if (this.speaking) {
        this.speakingMs += dtMs;
      }
      if (this.silenceStartMs !== null) {
        const gapMs = timeMs - this.silenceStartMs;
        if (gapMs >= this.minPauseMs) {
          closedPause = {
            startSec: this.silenceStartMs / 1000,
            endSec: timeMs / 1000,
            durationSec: gapMs / 1000,
          };
          this.pauses.push(closedPause);
        }
        this.silenceStartMs = null;
      }
      this.speaking = true;
    } else {
      this.adaptFloor(safeDb, 0.08, 0.015);
      if (this.firstSpeechMs !== null && this.silenceStartMs === null) {
        this.silenceStartMs = timeMs;
      }
      this.speaking = false;
    }

    return {
      speaking: this.speaking,
      noiseFloorDb: this.noiseFloorDb,
      currentPauseMs: this.getCurrentPauseMs(timeMs),
      closedPause,
    };
  }

  finish(endTimeMs?: number): PauseInterval[] {
    const finalMs = endTimeMs ?? this.lastTimeMs ?? 0;
    if (this.firstSpeechMs !== null && this.silenceStartMs !== null) {
      const gapMs = finalMs - this.silenceStartMs;
      if (gapMs >= this.minPauseMs) {
        this.pauses.push({
          startSec: this.silenceStartMs / 1000,
          endSec: finalMs / 1000,
          durationSec: gapMs / 1000,
        });
      }
    }
    this.silenceStartMs = null;
    this.speaking = false;
    return this.getPauses();
  }

  private adaptFloor(db: number, downAlpha: number, upAlpha: number): void {
    if (this.noiseFloorDb === null) {
      this.noiseFloorDb = db;
      return;
    }
    if (db < this.noiseFloorDb) {
      this.noiseFloorDb += (db - this.noiseFloorDb) * downAlpha;
    } else {
      this.noiseFloorDb += (db - this.noiseFloorDb) * upAlpha;
    }
  }
}
