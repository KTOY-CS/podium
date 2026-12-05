import { describe, expect, it } from "vitest";
import {
  BUBBLE_STAGGER_MS,
  LOCAL_BUBBLE_COOLDOWN_MS,
  MOOD_DWELL_MS,
  applause,
  applyReactions,
  initialAudience,
  poseOf,
  raiseHand,
  roomEnergy,
  tick,
  trimStageBubble,
  visibleBubble,
  type TickSignals,
} from "../../../shared/audience.js";
import {
  ahReport,
  findPeakAndCliffMoments,
  fullTranscript,
  pauseSummary,
  timedTranscript,
  timerReport,
  wordReport,
} from "../../../shared/report.js";
import type { AttentionSnapshot, PersonaReaction } from "../../../shared/schemas.js";

function baseSignals(overrides: Partial<TickSignals> = {}): TickSignals {
  return {
    nowMs: 10000,
    elapsedSec: 25,
    wpm: 140,
    currentPauseSec: 0,
    fillersInLast10s: 0,
    cameraOn: true,
    motionEnergy: 0.08,
    frozenSec: 0,
    leanIn: false,
    dtSec: 0.25,
    ...overrides,
  };
}

describe("shared/audience", () => {
  it("initializes tan=50, mei=55, rose=65 and computes roomEnergy", () => {
    const s = initialAudience(0);
    expect(s.listeners.tan.attention).toBe(50);
    expect(s.listeners.mei.attention).toBe(55);
    expect(s.listeners.rose.attention).toBe(65);
    expect(roomEnergy(s)).toBe(57);
  });

  it("trims stageBubble to at most 5 words", () => {
    expect(trimStageBubble("Clean one two three!")).toBe("Clean one two three!");
    expect(
      trimStageBubble("One two three four five six seven eight")
    ).toBe("One two three four five");
    expect(trimStageBubble("   ")).toBe("");
  });

  it("applies reactions immutably, clamps attention 0..100, and stores innerThought", () => {
    const s0 = initialAudience(0);
    const reactions: PersonaReaction[] = [
      {
        personaId: "tan",
        delta: 18,
        mood: "impressed",
        stageBubble: "Clean 1-2-3 structure right there!",
        innerThought: "Finally a speaker with concrete numbers and clean structure.",
      },
      {
        personaId: "mei",
        delta: -18,
        mood: "bored",
        stageBubble: "Wake me up please",
        innerThought: "This opening needs way more energy and physical presence.",
      },
      {
        personaId: "rose",
        delta: 10,
        mood: "engaged",
        stageBubble: "So warm and heartfelt today!",
        innerThought: "I love how honest and open this story feels.",
      },
    ];

    const s1 = applyReactions(s0, reactions, { nowMs: 5000, timeSec: 5 });

    // Input s0 was never mutated
    expect(s0.listeners.tan.attention).toBe(50);
    expect(s0.thoughts).toHaveLength(0);

    expect(s1.listeners.tan.attention).toBe(68);
    expect(s1.listeners.mei.attention).toBe(37);
    expect(s1.listeners.rose.attention).toBe(75);
    expect(s1.thoughts).toHaveLength(3);

    // Max 2 bubbles kept (tan |18| and mei |-18| beat rose |10|), staggered by 1.4s
    expect(s1.listeners.rose.bubble).toBeNull();
    expect(s1.listeners.tan.bubble?.text.split(" ").length).toBeLessThanOrEqual(5);
    expect(visibleBubble(s1.listeners.tan, 5000)).not.toBeNull();
    expect(visibleBubble(s1.listeners.mei, 5000)).toBeNull();
    expect(
      visibleBubble(s1.listeners.mei, 5000 + BUBBLE_STAGGER_MS)
    ).not.toBeNull();
  });

  it("enforces 3s mood dwell unless overridden by |delta| >= 12, jokeLanded, or dramatic_act_out", () => {
    const s0 = initialAudience(0);
    // Small delta within dwell window (< 3000ms) -> mood stays neutral
    const s1 = applyReactions(
      s0,
      [
        {
          personaId: "tan",
          delta: 4,
          mood: "engaged",
          stageBubble: "",
          innerThought: "Good start so far.",
        },
      ],
      { nowMs: 1000 }
    );
    expect(s1.listeners.tan.mood).toBe("neutral");

    // Strong delta (|12|) overrides dwell immediately
    const s2 = applyReactions(
      s1,
      [
        {
          personaId: "tan",
          delta: 12,
          mood: "impressed",
          stageBubble: "Sharp point!",
          innerThought: "That specific metric really landed.",
        },
      ],
      { nowMs: 1500 }
    );
    expect(s2.listeners.tan.mood).toBe("impressed");

    // dramatic_act_out also overrides dwell
    const s3 = applyReactions(
      s2,
      [
        {
          personaId: "mei",
          delta: 5,
          mood: "engaged",
          stageBubble: "Love that mime!",
          innerThought: "Acting that out woke up the whole front row.",
        },
      ],
      { nowMs: 2000, bodyAct: "dramatic_act_out" }
    );
    expect(s3.listeners.mei.mood).toBe("engaged");

    // After 3s dwell, normal delta switches mood
    const s4 = applyReactions(
      s3,
      [
        {
          personaId: "rose",
          delta: 3,
          mood: "engaged",
          stageBubble: "",
          innerThought: "Warm tone.",
        },
      ],
      { nowMs: MOOD_DWELL_MS + 100 }
    );
    expect(s4.listeners.rose.mood).toBe("engaged");
  });

  it("triggers laugh pose and amused mood on jokeLanded", () => {
    const s0 = initialAudience(0);
    const s1 = applyReactions(
      s0,
      [
        {
          personaId: "mei",
          delta: 8,
          mood: "engaged",
          stageBubble: "Haha!",
          innerThought: "That self-deprecating punchline landed cleanly.",
        },
      ],
      { nowMs: 1000, jokeLanded: true }
    );
    expect(s1.listeners.mei.mood).toBe("amused");
    expect(poseOf(s1.listeners.mei, 1500)).toBe("laugh");
  });

  it("handles positive micro-cues in tick(): Power Beat, expressive gesture, Stage Whisper", () => {
    const s0 = initialAudience(0);

    // Power Beat: vocal emphasis + 2.2s deliberate pause -> Tan nods
    const sPower = tick(
      s0,
      baseSignals({
        nowMs: 5000,
        recentPauseSec: 2.2,
        recentPeakDb: -22,
      })
    );
    expect(sPower.listeners.tan.mood).toBe("engaged");
    expect(poseOf(sPower.listeners.tan, 5500)).toBe("nod");
    expect(sPower.listeners.tan.attention).toBeGreaterThan(50);

    // Expressive gesture + good pace lifts Rose
    const sGesture = tick(
      s0,
      baseSignals({ nowMs: 6000, wpm: 145, motionEnergy: 0.12 })
    );
    expect(sGesture.listeners.rose.attention).toBeGreaterThan(65);

    // Stage Whisper Lean-In pulls all 3 forward into lean
    const sWhisper = tick(
      s0,
      baseSignals({
        nowMs: 7000,
        cameraOn: true,
        leanIn: true,
        speakingDb: -38,
      })
    );
    expect(poseOf(sWhisper.listeners.tan, 7500)).toBe("lean");
    expect(poseOf(sWhisper.listeners.mei, 7500)).toBe("lean");
    expect(poseOf(sWhisper.listeners.rose, 7500)).toBe("lean");
  });

  it("handles negative local rules and 12s cooldown in tick()", () => {
    const s0 = initialAudience(0);

    // Pause > 4s drains Mei & Tan
    const sPause4 = tick(s0, baseSignals({ nowMs: 5000, currentPauseSec: 4.5 }));
    expect(sPause4.listeners.mei.attention).toBeLessThan(55);
    expect(sPause4.listeners.tan.attention).toBeLessThan(50);

    // Pause > 6s puts Mei on her phone
    const sPause6 = tick(s0, baseSignals({ nowMs: 5000, currentPauseSec: 6.5 }));
    expect(poseOf(sPause6.listeners.mei, 5500)).toBe("phone");
    expect(sPause6.listeners.mei.bubble?.text).toBe("Is that the end?");

    // WPM > 185 after 20s confuses Tan
    const sFast = tick(s0, baseSignals({ nowMs: 25000, elapsedSec: 25, wpm: 195 }));
    expect(sFast.listeners.tan.mood).toBe("confused");
    expect(sFast.listeners.tan.bubble?.text).toBe("Slow down—losing you.");

    // Cooldown prevents a second local bubble on Tan within 12s
    const sFillerSoon = tick(
      sFast,
      baseSignals({ nowMs: 26000, elapsedSec: 26, wpm: 140, fillersInLast10s: 4 })
    );
    expect(sFillerSoon.listeners.tan.bubble?.text).toBe("Slow down—losing you.");

    // After 12s cooldown, filler cluster triggers Tan's sceptical bubble
    const sFillerAfter = tick(
      sFast,
      baseSignals({
        nowMs: 25000 + LOCAL_BUBBLE_COOLDOWN_MS + 100,
        elapsedSec: 38,
        wpm: 140,
        fillersInLast10s: 3,
      })
    );
    expect(sFillerAfter.listeners.tan.mood).toBe("sceptical");
    expect(sFillerAfter.listeners.tan.bubble?.text).toBe("Um. Again.");

    // WPM < 95 after 20s bores Mei
    const sSlow = tick(s0, baseSignals({ nowMs: 25000, elapsedSec: 25, wpm: 80 }));
    expect(sSlow.listeners.mei.mood).toBe("bored");
    expect(sSlow.listeners.mei.bubble?.text).toBe("Pick up the pace?");

    // Frozen statue > 15s with camera on bores Mei
    const sFrozen = tick(
      s0,
      baseSignals({ nowMs: 25000, cameraOn: true, frozenSec: 16 })
    );
    expect(sFrozen.listeners.mei.mood).toBe("bored");
    expect(sFrozen.listeners.mei.bubble?.text).toBe("Move a little!");
  });

  it("supports applause(), raiseHand(), and Mei low-attention phone pose", () => {
    const s0 = initialAudience(0);
    const sClap = applause(s0, 10000);
    expect(poseOf(sClap.listeners.tan, 11000)).toBe("clap");
    expect(poseOf(sClap.listeners.mei, 11000)).toBe("clap");
    expect(poseOf(sClap.listeners.rose, 11000)).toBe("clap");

    const sHand = raiseHand(s0, "tan", 12000);
    expect(poseOf(sHand.listeners.tan, 13000)).toBe("hand");
    expect(poseOf(sHand.listeners.mei, 13000)).toBe("idle");

    const sLowMei = applyReactions(
      s0,
      [
        {
          personaId: "mei",
          delta: -18,
          mood: "bored",
          stageBubble: "",
          innerThought: "Lost interest completely.",
        },
      ],
      { nowMs: 5000 }
    );
    const sVeryLowMei = applyReactions(
      sLowMei,
      [
        {
          personaId: "mei",
          delta: -18,
          mood: "bored",
          stageBubble: "",
          innerThought: "Checking messages now.",
        },
      ],
      { nowMs: 10000 }
    );
    expect(sVeryLowMei.listeners.mei.attention).toBeLessThan(30);
    expect(poseOf(sVeryLowMei.listeners.mei, 11000)).toBe("phone");
  });
});

describe("shared/report", () => {
  it("builds timerReport with formatted clock, light, and qualification", () => {
    const r = timerReport(95, "tableTopics");
    expect(r.formatted).toBe("1:35");
    expect(r.light).toBe("amber");
    expect(r.qualifies).toBe(true);
    expect(r.status).toBe("ok");
  });

  it("aggregates fillers in ahReport sorted by timeSec", () => {
    const report = ahReport([
      {
        fillers: [
          { word: "Um", timeSec: 12.4 },
          { word: "uh", timeSec: 4.1 },
        ],
      },
      {
        fillers: [{ word: "um", timeSec: 18.0 }],
      },
    ]);
    expect(report.total).toBe(3);
    expect(report.byWord).toEqual({ um: 2, uh: 1 });
    expect(report.moments.map((m) => m.timeSec)).toEqual([4.1, 12.4, 18.0]);
  });

  it("summarizes wordOfDay usage and pause metrics", () => {
    expect(
      wordReport("resilient", [{ wordOfDayUses: 0 }, { wordOfDayUses: 2 }])
    ).toEqual({
      wordOfDay: "resilient",
      count: 2,
      used: true,
    });

    const ps = pauseSummary([
      { startSec: 10, endSec: 12, durationSec: 2.0 },
      { startSec: 20, endSec: 25.5, durationSec: 5.5 },
      { startSec: 30, endSec: 32.5, durationSec: 2.5 },
    ]);
    expect(ps).toEqual({
      count: 3,
      totalSec: 10,
      longestSec: 5.5,
      awkwardCount: 1,
      powerCount: 2,
    });
  });

  it("formats fullTranscript and timedTranscript skipping empty clips", () => {
    const windows = [
      { startSec: 0, transcript: "Good evening everyone." },
      { startSec: 6, transcript: "   " },
      { startSec: 12, transcript: "Let me share a quick story." },
    ];
    expect(fullTranscript(windows)).toBe(
      "Good evening everyone. Let me share a quick story."
    );
    expect(timedTranscript(windows)).toBe(
      "[0:00] Good evening everyone.\n[0:12] Let me share a quick story."
    );
  });

  it("finds peakMoment and cliffMoment from attention history and windows", () => {
    const history: AttentionSnapshot[] = [
      { timeSec: 0, tan: 50, mei: 55, rose: 65 }, // avg 56.67
      { timeSec: 6, tan: 68, mei: 75, rose: 82 }, // avg 75.0 (+18.3)
      { timeSec: 12, tan: 65, mei: 72, rose: 80 }, // avg 72.3 (-2.7)
      { timeSec: 18, tan: 40, mei: 42, rose: 60 }, // avg 47.3 (-25.0)
    ];
    const windows = [
      {
        startSec: 0,
        endSec: 6,
        transcript: "I opened with a bold question.",
        bodyNote: "Opened both arms wide on hook",
      },
      {
        startSec: 12,
        endSec: 18,
        transcript: "Um uh I lost my train of thought there.",
        bodyNote: "",
      },
    ];

    const { peakMoment, cliffMoment } = findPeakAndCliffMoments(
      history,
      windows
    );
    expect(peakMoment).not.toBeNull();
    expect(peakMoment?.timeSec).toBe(6);
    expect(peakMoment?.delta).toBeCloseTo(18.3, 1);
    expect(peakMoment?.label).toBe("Opened both arms wide on hook");

    expect(cliffMoment).not.toBeNull();
    expect(cliffMoment?.timeSec).toBe(18);
    expect(cliffMoment?.delta).toBeCloseTo(-25, 1);
    expect(cliffMoment?.label).toContain("lost my train of thought");

    expect(findPeakAndCliffMoments([])).toEqual({
      peakMoment: null,
      cliffMoment: null,
    });
  });
});
