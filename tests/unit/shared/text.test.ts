import { describe, expect, it } from "vitest";
import {
  SOUND_FILLERS,
  countSoundFillers,
  countWordUses,
  countWords,
  coverage,
  isFormOf,
  normalize,
  stripVocalTags,
} from "../../../shared/text.js";

describe("shared/text", () => {
  it("normalizes punctuation, smart quotes, case, and whitespace", () => {
    expect(normalize("  Hello, “World”!  It’s   Podium—2026. ")).toBe(
      "hello world it's podium 2026"
    );
    expect(normalize("")).toBe("");
  });

  it("counts Latin words and counts each Chinese character as 1 word", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   ... !!! ")).toBe(0);
    expect(countWords("One two three")).toBe(3);
    expect(countWords("你好世界")).toBe(4);
    expect(countWords("Hello 世界 2026")).toBe(4);
  });

  it("matches inflected English word forms with isFormOf", () => {
    expect(isFormOf("Resilient", "resilient")).toBe(true);
    expect(isFormOf("catalysts", "catalyst")).toBe(true);
    expect(isFormOf("spearheading", "spearhead")).toBe(true);
    expect(isFormOf("spearheaded", "spearhead")).toBe(true);
    expect(isFormOf("making", "make")).toBe(true);
    expect(isFormOf("carried", "carry")).toBe(true);
    expect(isFormOf("stopped", "stop")).toBe(true);
    expect(isFormOf("completely", "unrelated")).toBe(false);
  });

  it("counts single-word and multi-word phrase uses in countWordUses", () => {
    expect(
      countWordUses(
        "We spearheaded the launch, and then she spearheads the next sprint.",
        "spearhead"
      )
    ).toBe(2);

    expect(
      countWordUses(
        "Our cohort hit 40% retention in Q1 and kept 40% retention in Q2.",
        "40% retention"
      )
    ).toBe(2);

    expect(
      countWordUses(
        "Here's to the quiet builders who never ask for applause.",
        "here's to the quiet builders"
      )
    ).toBe(1);

    expect(countWordUses("Any speech text", "")).toBe(0);
  });

  it("counts sound fillers including stretched variants and ignores normal words", () => {
    expect(SOUND_FILLERS).toContain("um");
    expect(SOUND_FILLERS).toContain("uh");

    const res = countSoundFillers(
      "Um, I was uhhh thinking, er, about summer and umbrella, hmmm, ah!"
    );
    expect(res.total).toBe(5);
    expect(res.counts.um).toBe(1);
    expect(res.counts.uh).toBe(1);
    expect(res.counts.er).toBe(1);
    expect(res.counts.hmm).toBe(1);
    expect(res.counts.ah).toBe(1);
  });

  it("ignores inline vocal tags when counting sound fillers", () => {
    const res = countSoundFillers("<throat-clearing> Good evening everyone <sigh>");
    expect(res.total).toBe(0);
  });

  it("computes token coverage between quote and transcript for strict grounding", () => {
    const transcript =
      "Last November I wore brand new hiking boots up Mount Kinabalu and regretted it immediately.";
    expect(
      coverage("wore brand new hiking boots up Mount Kinabalu", transcript)
    ).toBe(1);
    expect(
      coverage("completely hallucinated quote about Mars rockets", transcript)
    ).toBe(0);
    expect(coverage("brand new boots on Everest", transcript)).toBeCloseTo(
      0.6,
      5
    );
    expect(coverage("", transcript)).toBe(0);
  });

  it("strips Gemini 3.8 TTS angle-bracket vocal tags cleanly", () => {
    expect(
      stripVocalTags("<throat-clearing> Prove that claim. <short pause> Next?")
    ).toBe("Prove that claim. Next?");
    expect(stripVocalTags("No tags here.")).toBe("No tags here.");
    expect(stripVocalTags("")).toBe("");
  });
});
