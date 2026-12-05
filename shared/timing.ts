import { PRESET_IDS, type PresetId } from "./schemas.js";

export { PRESET_IDS, type PresetId };

export type TimerLight = "none" | "green" | "amber" | "red" | "overtime";
export type TimerQualificationStatus = "under" | "ok" | "over";

export interface TimingPreset {
  id: PresetId;
  label: string;
  greenSec: number;
  amberSec: number;
  redSec: number;
  graceUnderSec: number;
  graceOverSec: number;
  minQualifySec: number;
  maxQualifySec: number;
}

export const TIMING_PRESETS: Record<PresetId, TimingPreset> = {
  tableTopics: {
    id: "tableTopics",
    label: "Table Topics (1–2 min)",
    greenSec: 60,
    amberSec: 90,
    redSec: 120,
    graceUnderSec: 0,
    graceOverSec: 30,
    minQualifySec: 60,
    maxQualifySec: 150,
  },
  pitch: {
    id: "pitch",
    label: "Pitch / Toast (2–3 min)",
    greenSec: 120,
    amberSec: 150,
    redSec: 180,
    graceUnderSec: 30,
    graceOverSec: 30,
    minQualifySec: 90,
    maxQualifySec: 210,
  },
  prepared: {
    id: "prepared",
    label: "Prepared Speech (5–7 min)",
    greenSec: 300,
    amberSec: 360,
    redSec: 420,
    graceUnderSec: 30,
    graceOverSec: 30,
    minQualifySec: 270,
    maxQualifySec: 450,
  },
  evaluation: {
    id: "evaluation",
    label: "Evaluation (2–3 min)",
    greenSec: 120,
    amberSec: 150,
    redSec: 180,
    graceUnderSec: 30,
    graceOverSec: 30,
    minQualifySec: 90,
    maxQualifySec: 210,
  },
};

export function resolvePreset(preset: PresetId | TimingPreset): TimingPreset {
  return typeof preset === "string" ? TIMING_PRESETS[preset] : preset;
}

export function lightAt(
  sec: number,
  preset: PresetId | TimingPreset
): TimerLight {
  const p = resolvePreset(preset);
  if (!Number.isFinite(sec) || sec < p.greenSec) return "none";
  if (sec < p.amberSec) return "green";
  if (sec < p.redSec) return "amber";
  if (sec <= p.maxQualifySec) return "red";
  return "overtime";
}

export function timerStatus(
  sec: number,
  preset: PresetId | TimingPreset
): TimerQualificationStatus {
  const p = resolvePreset(preset);
  if (!Number.isFinite(sec) || sec < p.minQualifySec) return "under";
  if (sec > p.maxQualifySec) return "over";
  return "ok";
}

export function qualifies(
  sec: number,
  preset: PresetId | TimingPreset
): boolean {
  return timerStatus(sec, preset) === "ok";
}

export function formatClock(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

export function curveballAt(
  preset: PresetId | TimingPreset,
  rand: () => number = Math.random
): number {
  const p = resolvePreset(preset);
  const raw = rand();
  const clamped = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.5;
  const earliest = Math.max(20, Math.round(p.greenSec * 0.55));
  const latest = Math.max(earliest + 5, Math.round(p.amberSec * 0.9));
  return Math.round(earliest + clamped * (latest - earliest));
}
