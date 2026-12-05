import { describe, expect, it } from "vitest";
import { DemoBrain } from "../../../server/brain/demo.js";

describe("server/brain/demo", () => {
  it("runs the 10-clip Mount Kinabalu script with joke in clip 4, word-of-day in clip 6, and 5 fillers", async () => {
    const brain = new DemoBrain();
    const windows = [];

    for (let i = 0; i < 10; i += 1) {
      const w = await brain.window({
        audioBase64: "UklGRg==",
        frameStripBase64: "AAAA",
        startSec: i * 6,
        endSec: (i + 1) * 6,
        phase: "speech",
        topic: "Small mistake lesson",
        wordOfDay: "resilient",
        scenarioId: "club",
        recentTranscript: "",
      });
      windows.push(w);
    }

    expect(windows[0].transcript).toContain("Mount Kinabalu");
    expect(windows[3].jokeLanded).toBe(true);
    expect(windows[5].wordOfDayUses).toBe(1);
    const totalFillers = windows.reduce((sum, w) => sum + w.fillers.length, 0);
    expect(totalFillers).toBeGreaterThanOrEqual(5);

    const bodyActs = new Set(windows.map((w) => w.bodyAct));
    expect(bodyActs.has("open_arms")).toBe(true);
    expect(bodyActs.has("finger_count")).toBe(true);
    expect(bodyActs.has("dramatic_act_out")).toBe(true);

    // Evaluate the 10 clips -> 0 dropped claims
    const evaluation = await brain.evaluate({
      topic: "Small mistake lesson",
      wordOfDay: "resilient",
      scenarioId: "club",
      presetId: "tableTopics",
      cameraOn: true,
      durationSec: 60,
      timerSec: 60,
      speakingSec: 52,
      wpm: 142,
      vocalDynamicRangeDb: 16,
      windows,
      pauses: [],
      history: [],
    });
    expect(evaluation.droppedClaims).toBe(0);
    expect(evaluation.scorecard).toHaveLength(8);
    expect(evaluation.audienceVerdicts).toHaveLength(3);
  });

  it("supports topics, camera-aware curveballs, lowest-attention questions, reverse eval, audience, and null tts", async () => {
    const brain = new DemoBrain();

    const seenTopics = new Set<string>();
    for (let i = 0; i < 6; i += 1) {
      seenTopics.add((await brain.topic("club")).topic);
    }
    expect(seenTopics.size).toBe(6);

    const verbalOnly = await brain.curveball({
      topic: "Test",
      cameraOn: false,
      scenarioId: "club",
    });
    expect(verbalOnly.kind).toBe("verbal");

    const q = await brain.question({
      topic: "Test",
      transcript: "I hiked up a mountain.",
      finalAttention: { tan: 70, mei: 35, rose: 80 },
      scenarioId: "club",
    });
    expect(q.personaId).toBe("mei");

    const flawed = await brain.flawedSpeech();
    expect(flawed.flaws).toHaveLength(4);
    expect(flawed.strengths).toHaveLength(2);

    const grade = await brain.grade({
      speech: flawed,
      evaluatorTranscript:
        "Great vivid coffee opening! Try cutting the um filler cluster, prove the 92 percent stat, skip the pantry cat tangent, and tighten your weak closing. I also loved the 25 minute standup example. Keep it up, great job!",
    });
    expect(grade.score).toBe(100);

    const customAudience = await brain.audience("3 tough hospital board directors");
    expect(customAudience.personas).toHaveLength(3);

    expect(
      await brain.tts({ text: "Hi", voice: "Charon", style: "dry", fast: false })
    ).toBeNull();
  });
});
