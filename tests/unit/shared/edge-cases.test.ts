import { describe, expect, it } from "vitest";
import {
  VoiceActivity,
  concatInt16,
  downsample,
  encodeWav,
  floatToInt16,
  rollingDynamicRangeDb,
  toDb,
  wordsPerMinute,
} from "../../../shared/audio.js";
import {
  BUBBLE_LIFETIME_MS,
  applyReactions,
  initialAudience,
  poseOf,
  raiseHand,
  roomEnergy,
  tick,
  visibleBubble,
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
import {
  countSoundFillers,
  countWordUses,
  countWords,
  coverage,
  hasChinese,
  isFormOf,
  normalize,
  stripVocalTags,
} from "../../../shared/text.js";
import {
  TIMING_PRESETS,
  curveballAt,
  formatClock,
  lightAt,
  qualifies,
} from "../../../shared/timing.js";
import { MotionActivity, VISION_GRID_SIZE } from "../../../shared/vision.js";

describe("shared edge cases", () => {
  it("handles NaN and negative seconds in lightAt and qualifies", () => {
    expect(lightAt(-5, "tableTopics")).toBe("none");
    expect(lightAt(Number.NaN, "pitch")).toBe("none");
    expect(qualifies(-1, "prepared")).toBe(false);
    expect(qualifies(Number.NaN, "evaluation")).toBe(false);
  });

  it("handles custom TimingPreset objects in lightAt and curveballAt", () => {
    const custom = { ...TIMING_PRESETS.tableTopics };
    expect(lightAt(60, custom)).toBe("green");
    expect(curveballAt(custom, () => Number.NaN)).toBeGreaterThanOrEqual(20);
  });

  it("handles large clock values cleanly in formatClock", () => {
    expect(formatClock(3661)).toBe("61:01");
    expect(formatClock(59.99)).toBe("0:59");
  });

  it("detects Chinese characters reliably across repeated calls", () => {
    expect(hasChinese("演讲比赛")).toBe(true);
    expect(hasChinese("演讲比赛")).toBe(true);
    expect(hasChinese("English only")).toBe(false);
  });

  it("handles mixed Chinese and English word counting and coverage", () => {
    expect(countWords("我爱 Podium 演讲")).toBe(5);
    expect(coverage("我爱 Podium", "今天我爱 Podium 舞台")).toBe(1);
  });

  it("handles possessive apostrophes and short words in isFormOf", () => {
    expect(isFormOf("mentor's", "mentor")).toBe(true);
    expect(isFormOf("go", "go")).toBe(true);
    expect(isFormOf("go", "got")).toBe(false);
    expect(isFormOf("", "test")).toBe(false);
  });

  it("counts non-overlapping multi-word phrases with inflected last word", () => {
    expect(
      countWordUses("We never stopped, we never stops, we never stop.", "never stop")
    ).toBe(3);
  });

  it("normalizes stretched sound fillers and skips non-filler words", () => {
    const summary = countSoundFillers("ummmm uhh ermmm mmm umbrella rhythm");
    expect(summary.total).toBe(4);
    expect(summary.matches).toEqual(["um", "uh", "erm", "mm"]);
  });

  it("strips multiple adjacent vocal tags without leaving double spaces", () => {
    expect(stripVocalTags("<breath><short pause> Hello <laugh> world!")).toBe(
      "Hello world!"
    );
  });

  it("handles empty buffers in downsample, concatInt16, floatToInt16, and encodeWav", () => {
    expect(downsample(new Float32Array(0), 48000, 16000).length).toBe(0);
    expect(downsample(new Float32Array([0.5, -0.5]), 16000, 16000)).toEqual(
      new Float32Array([0.5, -0.5])
    );
    expect(concatInt16([]).length).toBe(0);
    expect(floatToInt16(new Float32Array(0)).length).toBe(0);
    expect(encodeWav(new Int16Array(0), 16000).byteLength).toBe(44);
  });

  it("clamps toDb for NaN/Infinity and filters DB_FLOOR in rollingDynamicRangeDb", () => {
    expect(toDb(Number.NaN)).toBe(-120);
    expect(toDb(0, -96)).toBe(-96);
    expect(rollingDynamicRangeDb([-120, -120, -25])).toBe(0);
    expect(wordsPerMinute(100, Number.NaN)).toBe(0);
  });

  it("tracks speaking seconds and adapts noiseFloorDb in VoiceActivity", () => {
    const va = new VoiceActivity();
    va.seedFloor(-50);
    va.update(-55, 0);
    expect(va.getNoiseFloorDb()!).toBeLessThan(-50);
    va.update(-20, 1000);
    va.update(-20, 3500);
    expect(va.getSpeakingSec()).toBeCloseTo(2.5, 5);
    expect(va.isSpeaking()).toBe(true);
    expect(va.getCurrentPauseMs(3600)).toBe(0);
  });

  it("tracks lastEnergy and non-resetting summarizeWindow in MotionActivity", () => {
    const ma = new MotionActivity();
    const g1 = new Uint8Array(VISION_GRID_SIZE).fill(60);
    const g2 = new Uint8Array(VISION_GRID_SIZE).fill(120);
    ma.update(g1, 0);
    ma.update(g2, 250);
    expect(ma.getLastEnergy()).toBeGreaterThan(0.2);
    const s1 = ma.summarizeWindow(false);
    const s2 = ma.summarizeWindow(false);
    expect(s1).toEqual(s2);
  });

  it("clamps audience attention to [0, 100] on extreme deltas", () => {
    let s = initialAudience(0);
    for (let i = 0; i < 6; i++) {
      s = applyReactions(
        s,
        [
          {
            personaId: "tan",
            delta: 18,
            mood: "impressed",
            stageBubble: "",
            innerThought: "Great point.",
          },
          {
            personaId: "mei",
            delta: -18,
            mood: "bored",
            stageBubble: "",
            innerThought: "Losing me.",
          },
        ],
        { nowMs: (i + 1) * 5000 }
      );
    }
    expect(s.listeners.tan.attention).toBe(100);
    expect(s.listeners.mei.attention).toBe(0);
    expect(roomEnergy(s)).toBe(55);
  });

  it("expires bubbles after BUBBLE_LIFETIME_MS and clears previous raised hand", () => {
    const s0 = initialAudience(0);
    const s1 = applyReactions(
      s0,
      [
        {
          personaId: "tan",
          delta: 8,
          mood: "engaged",
          stageBubble: "Nice metric!",
          innerThought: "Concrete number landed well.",
        },
      ],
      { nowMs: 5000 }
    );
    expect(visibleBubble(s1.listeners.tan, 5000)).not.toBeNull();
    expect(
      visibleBubble(s1.listeners.tan, 5000 + BUBBLE_LIFETIME_MS)
    ).toBeNull();

    const sHand1 = raiseHand(s1, "tan", 10000);
    const sHand2 = raiseHand(sHand1, "rose", 11000);
    expect(poseOf(sHand2.listeners.tan, 12000)).not.toBe("hand");
    expect(poseOf(sHand2.listeners.rose, 12000)).toBe("hand");
  });

  it("does not trigger frozenStatue rule when cameraOn is false", () => {
    const s0 = initialAudience(0);
    const s1 = tick(s0, {
      nowMs: 25000,
      elapsedSec: 25,
      wpm: 140,
      currentPauseSec: 0,
      fillersInLast10s: 0,
      cameraOn: false,
      motionEnergy: 0,
      frozenSec: 30,
      leanIn: false,
    });
    expect(s1.listeners.mei.mood).toBe("neutral");
    expect(s1.listeners.mei.bubble).toBeNull();
  });

  it("handles empty inputs in report helpers cleanly", () => {
    expect(ahReport([])).toEqual({ total: 0, byWord: {}, moments: [] });
    expect(wordReport("catalyst", [])).toEqual({
      wordOfDay: "catalyst",
      count: 0,
      used: false,
    });
    expect(pauseSummary([])).toEqual({
      count: 0,
      totalSec: 0,
      longestSec: 0,
      awkwardCount: 0,
      powerCount: 0,
    });
    expect(fullTranscript([])).toBe("");
    expect(timedTranscript([])).toBe("");
    expect(timerReport(40, "tableTopics").status).toBe("under");
    expect(timerReport(200, "tableTopics").status).toBe("over");
  });

  it("returns null peakMoment when room only drops and null cliffMoment when room only rises", () => {
    const risingOnly = findPeakAndCliffMoments([
      { timeSec: 0, tan: 50, mei: 50, rose: 50 },
      { timeSec: 6, tan: 65, mei: 65, rose: 65 },
    ]);
    expect(risingOnly.peakMoment).not.toBeNull();
    expect(risingOnly.cliffMoment).toBeNull();

    const droppingOnly = findPeakAndCliffMoments([
      { timeSec: 0, tan: 70, mei: 70, rose: 70 },
      { timeSec: 6, tan: 55, mei: 55, rose: 55 },
    ]);
    expect(droppingOnly.peakMoment).toBeNull();
    expect(droppingOnly.cliffMoment).not.toBeNull();
  });

  it("maps every ListenerState mood to an expected Pose", () => {
    const s = initialAudience(0);
    const base = s.listeners.tan;
    expect(poseOf({ ...base, mood: "neutral" })).toBe("idle");
    expect(poseOf({ ...base, mood: "amused" })).toBe("laugh");
    expect(poseOf({ ...base, mood: "impressed" })).toBe("lean");
    expect(poseOf({ ...base, mood: "engaged", attention: 75 })).toBe("lean");
    expect(poseOf({ ...base, mood: "engaged", attention: 55 })).toBe("nod");
    expect(poseOf({ ...base, mood: "confused" })).toBe("puzzled");
    expect(poseOf({ ...base, mood: "sceptical" })).toBe("frown");
    expect(poseOf({ ...base, mood: "bored" })).toBe("slump");
    expect(poseOf({ ...base, mood: "distracted" })).toBe("slump");
    expect(poseOf({ ...s.listeners.mei, mood: "distracted" })).toBe("phone");
  });

  it("normalizes strings with mixed punctuation and numbers accurately", () => {
    expect(normalize("1-2-3... GO!!")).toBe("1 2 3 go");
  });
});
