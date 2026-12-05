import { describe, expect, it } from "vitest";
import {
  ALLOWED_VOICES,
  BODY_ACTS,
  EVALUATOR_VOICE,
  MOODS,
  PERSONAS,
  PERSONA_IDS,
  SPEAKER_VOICE,
} from "../../../shared/personas.js";
import {
  SCENARIOS,
  SCENARIO_IDS,
  SCENARIO_LIST,
  getScenario,
  scenarioToAudienceProfile,
} from "../../../shared/scenarios.js";
import { AudienceProfileZ, HexColorZ } from "../../../shared/schemas.js";

describe("shared/personas", () => {
  it("exports expected persona IDs, moods, body acts, and supporting voices", () => {
    expect(PERSONA_IDS).toEqual(["tan", "mei", "rose"]);
    expect(MOODS).toHaveLength(8);
    expect(BODY_ACTS).toHaveLength(10);
    expect(EVALUATOR_VOICE).toBe("Kore");
    expect(SPEAKER_VOICE).toBe("Puck");
  });

  it("defines valid colors, voices, and fallback speech params for every persona", () => {
    for (const id of PERSONA_IDS) {
      const p = PERSONAS[id];
      expect(p.id).toBe(id);
      expect(ALLOWED_VOICES).toContain(p.voice);
      expect(HexColorZ.safeParse(p.colors.top).success).toBe(true);
      expect(HexColorZ.safeParse(p.colors.accent).success).toBe(true);
      expect(HexColorZ.safeParse(p.colors.hair).success).toBe(true);
      expect(HexColorZ.safeParse(p.lineColor).success).toBe(true);
      expect(p.fallbackPitch).toBeGreaterThan(0.5);
      expect(p.fallbackRate).toBeGreaterThan(0.5);
      expect(p.sheet.length).toBeGreaterThan(50);
    }
  });

  it("assigns gender- and age-matched Gemini 3.8 voices and line colors", () => {
    expect(PERSONAS.tan.voice).toBe("Orus");
    expect(PERSONAS.tan.lineColor).toBe("#8DB4FF");
    expect(PERSONAS.mei.voice).toBe("Zephyr");
    expect(PERSONAS.mei.lineColor).toBe("#5FD6B4");
    expect(PERSONAS.rose.voice).toBe("Gacrux");
    expect(PERSONAS.rose.lineColor).toBe("#FF94B7");
  });
});

describe("shared/scenarios", () => {
  it("ships all 8 built-in scenario rooms including Google Hackathon Judges", () => {
    expect(SCENARIO_IDS).toEqual([
      "club",
      "hackathon",
      "pitch",
      "hotseat",
      "toast",
      "boardroom",
      "classroom",
      "press",
    ]);
    expect(SCENARIO_LIST).toHaveLength(8);
    expect(getScenario("hackathon")).toBe(SCENARIOS.hackathon);
    expect(SCENARIOS.hackathon.forceQna).toBe(true);
    expect(SCENARIOS.hackathon.keyPhraseLabel).toBe("Gemini Edge");
    expect(getScenario("pitch")).toBe(SCENARIOS.pitch);
  });

  it("sets expected default presets, Q&A forcing, and keyPhraseLabel", () => {
    expect(SCENARIOS.club.defaultPresetId).toBe("tableTopics");
    expect(SCENARIOS.club.keyPhraseLabel).toBe("Word of the Day");
    expect(SCENARIOS.club.forceQna).toBe(false);

    expect(SCENARIOS.pitch.defaultPresetId).toBe("pitch");
    expect(SCENARIOS.pitch.keyPhraseLabel).toBe("Key Metric / Ask");

    expect(SCENARIOS.hotseat.defaultPresetId).toBe("tableTopics");
    expect(SCENARIOS.hotseat.forceQna).toBe(true);
    expect(SCENARIOS.hotseat.keyPhraseLabel).toBe("Power Verb");

    expect(SCENARIOS.toast.defaultPresetId).toBe("pitch");
    expect(SCENARIOS.toast.keyPhraseLabel).toBe("Signature Phrase");
  });

  it("includes persona slot overrides and at least 3 sample prompts per room", () => {
    for (const id of SCENARIO_IDS) {
      const room = SCENARIOS[id];
      expect(room.samplePrompts.length).toBeGreaterThanOrEqual(3);
      for (const slot of PERSONA_IDS) {
        expect(room.personaOverrides[slot].slot).toBe(slot);
        expect(room.personaOverrides[slot].name.length).toBeGreaterThan(0);
      }
    }
  });

  it("converts every scenario into a valid AudienceProfileZ", () => {
    for (const id of SCENARIO_IDS) {
      const profile = scenarioToAudienceProfile(id);
      expect(AudienceProfileZ.safeParse(profile).success).toBe(true);
    }
  });
});
