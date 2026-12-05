import fs from "node:fs";
import path from "node:path";

export interface PodiumEnv {
  GEMINI_API_KEY: string;
  GEMINI_FAST_MODEL: string;
  GEMINI_EVAL_MODEL: string;
  GEMINI_DECISION_MODEL: string;
  GEMINI_TTS_MODEL: string;
  GEMINI_TTS_FAST_MODEL: string;
  GEMINI_LIVE_MODEL: string;
  GEMINI_LIVE_THINKING_MODEL: string;
  GEMINI_TRANSCRIBE_MODEL: string;
  GEMINI_API_VERSION: string;
  PORT: number;
  PODIUM_DEMO: boolean;
}

export function parseEnvText(raw: string): Record<string, string> {
  const cleaned = raw.replace(/^\uFEFF/, "");
  const out: Record<string, string> = {};

  for (const line of cleaned.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    if (key) {
      out[key] = value;
    }
  }

  return out;
}

export function loadEnv(
  envPath = path.resolve(process.cwd(), ".env"),
  target: Record<string, string | undefined> = process.env
): Record<string, string> {
  if (!fs.existsSync(envPath)) {
    return {};
  }

  const parsed = parseEnvText(fs.readFileSync(envPath, "utf8"));
  for (const [key, value] of Object.entries(parsed)) {
    if (target[key] === undefined) {
      target[key] = value;
    }
  }
  return parsed;
}

export function getEnv(
  source: Record<string, string | undefined> = process.env
): PodiumEnv {
  const parsedPort = Number(source.PORT ?? "8080");
  return {
    GEMINI_API_KEY: source.GEMINI_API_KEY?.trim() ?? "",
    GEMINI_FAST_MODEL:
      source.GEMINI_FAST_MODEL?.trim() || "gemini-4-hydrogen",
    GEMINI_EVAL_MODEL: source.GEMINI_EVAL_MODEL?.trim() || "gemini-4-hydrogen",
    GEMINI_DECISION_MODEL:
      source.GEMINI_DECISION_MODEL?.trim() || "gemini-decision-1",
    GEMINI_TTS_MODEL:
      source.GEMINI_TTS_MODEL?.trim() || "gemini-3.8-flash-tts",
    GEMINI_TTS_FAST_MODEL:
      source.GEMINI_TTS_FAST_MODEL?.trim() || "gemini-3.8-flash-lite-tts",
    GEMINI_LIVE_MODEL: source.GEMINI_LIVE_MODEL?.trim() || "gemini-3.8-live",
    GEMINI_LIVE_THINKING_MODEL:
      source.GEMINI_LIVE_THINKING_MODEL?.trim() ||
      "gemini-3.8-live-extended-thinking",
    GEMINI_TRANSCRIBE_MODEL:
      source.GEMINI_TRANSCRIBE_MODEL?.trim() || "gemini-3.5-transcribe-live",
    GEMINI_API_VERSION: source.GEMINI_API_VERSION?.trim() || "v1beta",
    PORT: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 8080,
    PODIUM_DEMO: source.PODIUM_DEMO === "1" || source.PODIUM_DEMO === "true",
  };
}
