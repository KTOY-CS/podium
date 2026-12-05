import type {
  AttentionSnapshot,
  BodyAct,
  FillerMoment,
  HighlightMoment,
  PauseInterval,
  PresetId,
} from "./schemas.js";
import {
  TIMING_PRESETS,
  formatClock,
  lightAt,
  qualifies,
  timerStatus,
  type TimerLight,
  type TimerQualificationStatus,
  type TimingPreset,
} from "./timing.js";

export interface TimerReport {
  timerSec: number;
  formatted: string;
  light: TimerLight;
  qualifies: boolean;
  status: TimerQualificationStatus;
  preset: TimingPreset;
}

export function timerReport(timerSec: number, presetId: PresetId): TimerReport {
  const preset = TIMING_PRESETS[presetId];
  return {
    timerSec,
    formatted: formatClock(timerSec),
    light: lightAt(timerSec, preset),
    qualifies: qualifies(timerSec, preset),
    status: timerStatus(timerSec, preset),
    preset,
  };
}

export interface AhReport {
  total: number;
  byWord: Record<string, number>;
  moments: FillerMoment[];
}

export function ahReport(
  windows: readonly { fillers: readonly FillerMoment[] }[]
): AhReport {
  const byWord: Record<string, number> = {};
  const moments: FillerMoment[] = [];

  for (const w of windows) {
    for (const f of w.fillers) {
      const key = f.word.toLowerCase().trim();
      if (!key) continue;
      byWord[key] = (byWord[key] ?? 0) + 1;
      moments.push({ word: key, timeSec: f.timeSec });
    }
  }

  moments.sort((a, b) => a.timeSec - b.timeSec);
  return {
    total: moments.length,
    byWord,
    moments,
  };
}

export interface WordReport {
  wordOfDay: string;
  count: number;
  used: boolean;
}

export function wordReport(
  wordOfDay: string,
  windows: readonly { wordOfDayUses: number }[]
): WordReport {
  let count = 0;
  for (const w of windows) {
    count += Math.max(0, w.wordOfDayUses);
  }
  return {
    wordOfDay,
    count,
    used: count > 0,
  };
}

export interface PauseSummary {
  count: number;
  totalSec: number;
  longestSec: number;
  awkwardCount: number;
  powerCount: number;
}

export function pauseSummary(pauses: readonly PauseInterval[]): PauseSummary {
  let totalSec = 0;
  let longestSec = 0;
  let awkwardCount = 0;
  let powerCount = 0;

  for (const p of pauses) {
    const d = Math.max(0, p.durationSec);
    totalSec += d;
    if (d > longestSec) longestSec = d;
    if (d > 4.0) awkwardCount++;
    if (d >= 1.5 && d <= 3.5) powerCount++;
  }

  return {
    count: pauses.length,
    totalSec: Math.round(totalSec * 10) / 10,
    longestSec: Math.round(longestSec * 10) / 10,
    awkwardCount,
    powerCount,
  };
}

export function fullTranscript(
  windows: readonly { transcript: string }[]
): string {
  return windows
    .map((w) => w.transcript.trim())
    .filter((t) => t.length > 0)
    .join(" ");
}

export function timedTranscript(
  windows: readonly { startSec: number; transcript: string }[]
): string {
  return windows
    .map((w) => ({ startSec: w.startSec, text: w.transcript.trim() }))
    .filter((w) => w.text.length > 0)
    .map((w) => `[${formatClock(w.startSec)}] ${w.text}`)
    .join("\n");
}

export interface PeakAndCliffResult {
  peakMoment: HighlightMoment | null;
  cliffMoment: HighlightMoment | null;
}

function snippetLabel(
  timeSec: number,
  windows: readonly {
    startSec: number;
    endSec: number;
    transcript: string;
    bodyAct?: BodyAct;
    bodyNote?: string;
  }[],
  fallback: string
): string {
  const match =
    windows.find((w) => timeSec >= w.startSec && timeSec <= w.endSec) ??
    windows.reduce<
      | {
          startSec: number;
          endSec: number;
          transcript: string;
          bodyAct?: BodyAct;
          bodyNote?: string;
        }
      | undefined
    >((best, w) => {
      if (!best) return w;
      const dCur = Math.abs((w.startSec + w.endSec) / 2 - timeSec);
      const dBest = Math.abs((best.startSec + best.endSec) / 2 - timeSec);
      return dCur < dBest ? w : best;
    }, undefined);

  if (!match) return fallback;
  if (match.bodyNote && match.bodyNote.trim().length > 0) {
    return match.bodyNote.trim();
  }
  const words = match.transcript.trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    const short = words.slice(0, 8).join(" ");
    return words.length > 8 ? `"${short}…"` : `"${short}"`;
  }
  return fallback;
}

export function findPeakAndCliffMoments(
  history: readonly AttentionSnapshot[],
  windows: readonly {
    startSec: number;
    endSec: number;
    transcript: string;
    bodyAct?: BodyAct;
    bodyNote?: string;
  }[] = []
): PeakAndCliffResult {
  if (history.length < 2) {
    return { peakMoment: null, cliffMoment: null };
  }

  let bestRise = 0;
  let bestRiseTime = 0;
  let worstDrop = 0;
  let worstDropTime = 0;

  const avg = (s: AttentionSnapshot) => (s.tan + s.mei + s.rose) / 3;

  for (let i = 1; i < history.length; i++) {
    const delta = avg(history[i]) - avg(history[i - 1]);
    if (delta > bestRise) {
      bestRise = delta;
      bestRiseTime = history[i].timeSec;
    }
    if (delta < worstDrop) {
      worstDrop = delta;
      worstDropTime = history[i].timeSec;
    }
  }

  const peakMoment: HighlightMoment | null =
    bestRise > 0
      ? {
          timeSec: bestRiseTime,
          delta: Math.round(bestRise * 10) / 10,
          label: snippetLabel(bestRiseTime, windows, "Room energy surged"),
        }
      : null;

  const cliffMoment: HighlightMoment | null =
    worstDrop < 0
      ? {
          timeSec: worstDropTime,
          delta: Math.round(worstDrop * 10) / 10,
          label: snippetLabel(worstDropTime, windows, "Room attention dipped"),
        }
      : null;

  return { peakMoment, cliffMoment };
}
