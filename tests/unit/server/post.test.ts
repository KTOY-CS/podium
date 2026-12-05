import { describe, expect, it } from "vitest";
import {
  AREAS,
  type EvaluateRequest,
  type EvaluationModel,
  type FlawedSpeech,
  type WindowModel,
} from "../../../shared/schemas.js";
import {
  countSoundFillers,
  countWordUses,
  coverage,
  findBestWindowMatch,
  trimStageBubble,
} from "../../../server/lib/ground.js";
import {
  fallbackWindow,
  postEvaluation,
  postGrade,
  postWindow,
} from "../../../server/lib/post.js";

describe("server/lib/ground & post", () => {
  it("counts sound fillers, word-of-day uses, coverage, and trims stage bubbles to 5 words", () => {
    expect(countSoundFillers("Um, I think, uh, we are resilient, er, yes.")).toEqual([
      "um",
      "uh",
      "er",
    ]);
    expect(countWordUses("Being resilient means staying resilient!", "resilient")).toBe(2);
    expect(coverage("new boots on the mountain", "I wore brand new boots on the mountain.")).toBe(1);
    expect(coverage("completely invented quote here", "I wore brand new boots on the mountain.")).toBeLessThan(0.7);
    expect(trimStageBubble("One two three four five six seven", 5)).toBe("One two three four five");
  });

  it("reconciles fillers, clamps timestamps, trims bubbles, and suppresses jokeLanded on silence", () => {
    const model: WindowModel = {
      transcript: "Um, I told them, uh, to stay resilient.",
      fillers: [{ word: "um", offsetSec: 99 }], // out-of-range offset, missing "uh"
      bodyAct: "open_arms",
      bodyNote: "Wide welcoming gesture",
      eyeContact: true,
      jokeLanded: true,
      reactions: [
        {
          personaId: "tan",
          delta: 12,
          mood: "engaged",
          stageBubble: "This bubble has way too many words here",
          innerThought: "Good concrete point even with the two brief fillers.",
        },
        {
          personaId: "mei",
          delta: 8,
          mood: "amused",
          stageBubble: "Love that energy!",
          innerThought: "Expressive hands really kept my attention locked in.",
        },
        {
          personaId: "rose",
          delta: 5,
          mood: "engaged",
          stageBubble: "",
          innerThought: "Warm delivery and natural use of the word of the day.",
        },
      ],
    };

    const res = postWindow(model, {
      startSec: 12,
      endSec: 18,
      wordOfDay: "resilient",
      frameStripBase64: "AAAA",
    });

    expect(res.fillers).toHaveLength(2);
    expect(res.fillers.every((f) => f.timeSec >= 12 && f.timeSec <= 18)).toBe(true);
    expect(res.fillers.map((f) => f.word).sort()).toEqual(["uh", "um"]);
    expect(res.wordOfDayUses).toBe(1);
    expect(res.reactions[0].stageBubble).toBe("This bubble has way too");
    expect(res.bodyAct).toBe("open_arms");

    // Silent clip suppresses jokeLanded, and camera-off clears bodyAct/eyeContact
    const silent = postWindow(
      { ...model, transcript: "   ", fillers: [], jokeLanded: true },
      { startSec: 0, endSec: 6, wordOfDay: "resilient" }
    );
    expect(silent.jokeLanded).toBe(false);
    expect(silent.bodyAct).toBe("none");
    expect(silent.eyeContact).toBe(false);
  });

  it("produces safe fallbackWindow on error", () => {
    const fb = fallbackWindow(6, 12, "timeout");
    expect(fb.fallback).toBe(true);
    expect(fb.error).toBe("timeout");
    expect(fb.reactions).toHaveLength(3);
    expect(fb.reactions.every((r) => r.delta === 0 && r.mood === "neutral")).toBe(true);
  });

  it("grounds evaluation quotes, re-anchors timestamps, tracks droppedClaims, and computes highlights", () => {
    const req: EvaluateRequest = {
      topic: "Mount Kinabalu lesson",
      wordOfDay: "resilient",
      scenarioId: "club",
      presetId: "tableTopics",
      cameraOn: true,
      durationSec: 24,
      timerSec: 24,
      speakingSec: 20,
      wpm: 145,
      vocalDynamicRangeDb: 18,
      windows: [
        {
          startSec: 0,
          endSec: 6,
          transcript: "Last October I stood at the foot of Mount Kinabalu in new boots.",
          fillers: [],
          wordOfDayUses: 0,
          bodyAct: "open_arms",
          bodyNote: "Wide gesture",
          eyeContact: true,
          jokeLanded: false,
          reactions: [],
        },
        {
          startSec: 6,
          endSec: 12,
          transcript: "By kilometer four a mountain squirrel stopped to judge my squeaky footwear.",
          fillers: [],
          wordOfDayUses: 0,
          bodyAct: "dramatic_act_out",
          bodyNote: "Shrug",
          eyeContact: true,
          jokeLanded: true,
          reactions: [],
        },
      ],
      pauses: [],
      history: [
        { timeSec: 0, tan: 50, mei: 55, rose: 65 },
        { timeSec: 6, tan: 62, mei: 75, rose: 78 },
        { timeSec: 12, tan: 48, mei: 58, rose: 68 },
      ],
    };

    const evalModel: EvaluationModel = {
      headline: "Strong storytelling with vivid visual details.",
      overallScore: 86,
      notes: [
        {
          kind: "worked",
          quote: "a mountain squirrel stopped to judge my squeaky footwear",
          timestampSec: 0, // wrong timestamp — should re-anchor to 6
          point: "Hilarious concrete visual.",
          howTo: "Hold the beat for one second.",
        },
        {
          kind: "try",
          quote: "I flew a helicopter over Paris and ate croissants", // hallucinated!
          timestampSec: 10,
          point: "Hallucinated claim.",
          howTo: "Stay on topic.",
        },
        {
          kind: "close",
          quote: "stood at the foot of Mount Kinabalu",
          timestampSec: 2,
          point: "Clear opening anchor.",
          howTo: "Keep eye contact.",
        },
      ],
      grammarian: {
        bestPhrase: {
          quote: "mountain squirrel stopped to judge",
          why: "Playful personification.",
        },
        slips: [
          { quote: "nonexistent hallucinated slip phrase", fix: "n/a" },
        ],
      },
      scorecard: AREAS.map((area) => ({ area, score: 4, note: "Good work." })),
      audienceVerdicts: [
        { personaId: "tan", verdict: "Crisp details." },
        { personaId: "mei", verdict: "Loved the squirrel!" },
        { personaId: "rose", verdict: "Warm and genuine." },
      ],
      curveballFeedback: "Should be stripped because no curveball was passed",
      qnaFeedback: "Should be stripped because Q&A was skipped",
    };

    const out = postEvaluation(evalModel, req, false);
    expect(out.notes[0].timestampSec).toBe(6);
    expect(out.notes[0].quote).toContain("mountain squirrel");
    expect(out.notes[1].quote).toBe("");
    expect(out.notes[1].timestampSec).toBeNull();
    expect(out.grammarian.slips).toHaveLength(0);
    expect(out.droppedClaims).toBe(2);
    expect(out.curveballFeedback).toBeNull();
    expect(out.qnaFeedback).toBeNull();
    expect(out.peakMoment?.timeSec).toBe(6);
    expect(out.cliffMoment?.timeSec).toBe(12);
  });

  it("finds quotes straddling adjacent windows", () => {
    const match = findBestWindowMatch("new boots my guide laughed", [
      { startSec: 0, endSec: 6, transcript: "I wore brand new boots" },
      { startSec: 6, endSec: 12, transcript: "my guide laughed quietly" },
    ]);
    expect(match.coverage).toBe(1);
    expect(match.timestampSec).toBe(6);
  });

  it("computes deterministic Reverse Evaluation grade math", () => {
    const speech: FlawedSpeech = {
      title: "Test Speech",
      script: "A".repeat(60),
      flaws: [
        { id: "f1", label: "F1", evidence: "e1", keywords: ["k1"] },
        { id: "f2", label: "F2", evidence: "e2", keywords: ["k2"] },
        { id: "f3", label: "F3", evidence: "e3", keywords: ["k3"] },
        { id: "f4", label: "F4", evidence: "e4", keywords: ["k4"] },
      ],
      strengths: ["S1", "S2"],
    };

    const perfect = postGrade(
      {
        caughtFlawIds: ["f1", "f2", "f3", "f4"],
        flawMatches: [
          { flawId: "f1", caught: true, whatUserSaid: "k1" },
          { flawId: "f2", caught: true, whatUserSaid: "k2" },
          { flawId: "f3", caught: true, whatUserSaid: "k3" },
          { flawId: "f4", caught: true, whatUserSaid: "k4" },
        ],
        openedWithCommend: true,
        gaveHowTos: true,
        closedWithEncouragement: true,
        strengthsNoticed: 2,
        coachingSummary: "Great evaluation!",
      },
      speech
    );
    expect(perfect.score).toBe(100);

    const partial = postGrade(
      {
        caughtFlawIds: ["f1", "f2", "bogus-id"],
        flawMatches: [],
        openedWithCommend: true,
        gaveHowTos: false,
        closedWithEncouragement: true,
        strengthsNoticed: 1,
        coachingSummary: "Halfway there.",
      },
      speech
    );
    // 2*15 + 10 + 0 + 5 + 5 = 50
    expect(partial.score).toBe(50);
    expect(partial.caughtFlawIds).toEqual(["f1", "f2"]);
  });
});
