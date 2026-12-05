import { describe, expect, it, vi } from "vitest";
import { AREAS, type EvaluateRequest } from "../../../shared/schemas.js";
import { GeminiBrain, SchemaError } from "../../../server/brain/gemini.js";
import type { GenAIClientLike } from "../../../server/lib/client.js";
import { getEnv } from "../../../server/lib/env.js";

const TEST_ENV = getEnv({});

describe("server/brain/gemini (offline with fake client)", () => {
  it("retries once on invalid Zod JSON and succeeds on second attempt", async () => {
    const createMock = vi
      .fn()
      .mockResolvedValueOnce({ output_text: '{"topic": "Too short"}' })
      .mockResolvedValueOnce({
        output_text: JSON.stringify({
          topic: "Describe a small everyday risk that changed how you approach challenges.",
          wordOfDay: "audacious",
          meaning: "willing to take bold, unconventional risks",
        }),
      });

    const fakeClient: GenAIClientLike = {
      interactions: { create: createMock },
    };

    const brain = new GeminiBrain(fakeClient, TEST_ENV);
    const topic = await brain.topic("club");

    expect(createMock).toHaveBeenCalledTimes(2);
    expect(topic.wordOfDay).toBe("audacious");
    // Second call should include validation error feedback
    const secondCall = createMock.mock.calls[1][0] as { input: string };
    expect(secondCall.input).toContain("failed validation");
  });

  it("throws SchemaError after retry also fails", async () => {
    const createMock = vi.fn().mockResolvedValue({ output_text: "not valid json" });
    const brain = new GeminiBrain(
      { interactions: { create: createMock } },
      TEST_ENV
    );

    await expect(brain.topic("club")).rejects.toBeInstanceOf(SchemaError);
    expect(createMock).toHaveBeenCalledTimes(2);
  });

  it("sends audio/wav and optional 3-frame image/jpeg strip on window()", async () => {
    const createMock = vi.fn().mockResolvedValue({
      output_text: JSON.stringify({
        transcript: "Um, welcome everyone to the stage.",
        fillers: [{ word: "um", offsetSec: 0.2 }],
        bodyAct: "open_arms",
        bodyNote: "Opened arms wide",
        eyeContact: true,
        jokeLanded: false,
        reactions: [
          {
            personaId: "tan",
            delta: 4,
            mood: "engaged",
            stageBubble: "Good opening!",
            innerThought: "Clear start, just drop the initial um next time.",
          },
          {
            personaId: "mei",
            delta: 5,
            mood: "engaged",
            stageBubble: "Nice energy!",
            innerThought: "Open arms right away made the room wake up.",
          },
          {
            personaId: "rose",
            delta: 6,
            mood: "engaged",
            stageBubble: "Warm welcome!",
            innerThought: "Such a warm greeting to start the talk.",
          },
        ],
      }),
    });

    const brain = new GeminiBrain(
      { interactions: { create: createMock } },
      TEST_ENV
    );

    const result = await brain.window({
      audioBase64: "UklGRg==",
      frameStripBase64: "/9j/4AAQ",
      startSec: 0,
      endSec: 6,
      phase: "speech",
      topic: "Test topic",
      wordOfDay: "welcome",
      scenarioId: "club",
      recentTranscript: "",
    });

    expect(result.bodyAct).toBe("open_arms");
    expect(result.wordOfDayUses).toBe(1);
    const payload = createMock.mock.calls[0][0] as {
      model: string;
      input: Array<{ type: string; mime_type?: string }>;
    };
    expect(payload.model).toBe("gemini-4-hydrogen");
    expect(payload.input.some((p) => p.type === "audio" && p.mime_type === "audio/wav")).toBe(true);
    expect(payload.input.some((p) => p.type === "image" && p.mime_type === "image/jpeg")).toBe(true);
  });

  it("blends calibrated Decision API scores on evaluate() and falls back if thinking rejected", async () => {
    const evalJson = JSON.stringify({
      headline: "Strong delivery with vivid examples and crisp close.",
      overallScore: 80,
      notes: [
        {
          kind: "worked",
          quote: "we cut latency by forty percent",
          timestampSec: 0,
          point: "Concrete metric.",
          howTo: "Pause after the number.",
        },
        {
          kind: "try",
          quote: "we cut latency by forty percent",
          timestampSec: 0,
          point: "Add vocal emphasis.",
          howTo: "Slow down on forty percent.",
        },
        {
          kind: "close",
          quote: "we cut latency by forty percent",
          timestampSec: 0,
          point: "Tie back at close.",
          howTo: "Echo the metric.",
        },
      ],
      grammarian: {
        bestPhrase: { quote: "cut latency by forty percent", why: "Specific and punchy." },
        slips: [],
      },
      scorecard: AREAS.map((area) => ({ area, score: 3, note: "Solid baseline." })),
      audienceVerdicts: [
        { personaId: "tan", verdict: "Good data." },
        { personaId: "mei", verdict: "Nice pace." },
        { personaId: "rose", verdict: "Warm tone." },
      ],
      curveballFeedback: null,
      qnaFeedback: null,
    });

    const interactionsCreate = vi
      .fn()
      .mockRejectedValueOnce(new Error("Unknown field: thinking_level"))
      .mockResolvedValueOnce({ output_text: evalJson });

    const answers: Record<string, { probabilities: Record<string, number> }> = {};
    AREAS.forEach((_, idx) => {
      // Probability 1.0 on index 4 -> score 5 out of 5 -> 100/100
      answers[`area_${idx}`] = { probabilities: { "4": 1.0 } };
    });

    const decisionsCreate = vi.fn().mockResolvedValue({ answers });

    const brain = new GeminiBrain(
      {
        interactions: { create: interactionsCreate },
        decisions: { create: decisionsCreate },
      },
      TEST_ENV
    );

    const req: EvaluateRequest = {
      topic: "Engineering win",
      wordOfDay: "",
      scenarioId: "pitch",
      presetId: "pitch",
      cameraOn: true,
      durationSec: 60,
      timerSec: 60,
      speakingSec: 50,
      wpm: 140,
      vocalDynamicRangeDb: 15,
      windows: [
        {
          startSec: 0,
          endSec: 6,
          transcript: "Last quarter we cut latency by forty percent across all regions.",
          fillers: [],
          wordOfDayUses: 0,
          bodyAct: "finger_count",
          bodyNote: "Counted metrics",
          eyeContact: true,
          jokeLanded: false,
          reactions: [],
        },
      ],
      pauses: [],
      history: [],
    };

    const result = await brain.evaluate(req);
    expect(interactionsCreate).toHaveBeenCalledTimes(2);
    expect(decisionsCreate).toHaveBeenCalledTimes(1);
    expect(result.calibratedByDecisionApi).toBe(true);
    // Blended (80 + 100) / 2 = 90
    expect(result.overallScore).toBe(90);
    // Blended (3 + 5) / 2 = 4
    expect(result.scorecard[0].score).toBe(4);
  });

  it("wraps audio/l16 TTS output in a RIFF/WAVE header and passes through audio/wav", async () => {
    const rawPcm = Buffer.alloc(64, 1);
    const wavBytes = Buffer.from("RIFFxxxxWAVEfmt ");

    const interactionsCreate = vi
      .fn()
      .mockResolvedValueOnce({
        outputs: [
          {
            type: "audio",
            mime_type: "audio/l16;rate=24000",
            data: rawPcm.toString("base64"),
          },
        ],
      })
      .mockResolvedValueOnce({
        outputs: [
          {
            type: "audio",
            mime_type: "audio/wav",
            data: wavBytes.toString("base64"),
          },
        ],
      });

    const brain = new GeminiBrain(
      { interactions: { create: interactionsCreate } },
      TEST_ENV
    );

    const wrapped = await brain.tts({
      text: "<throat-clearing> Good point.",
      voice: "Charon",
      style: "dry wit",
      fast: false,
    });
    expect(wrapped).not.toBeNull();
    expect(wrapped!.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wrapped!.subarray(8, 12).toString("ascii")).toBe("WAVE");
    expect(wrapped!.byteLength).toBe(44 + 64);

    const direct = await brain.tts({
      text: "Pivot now!",
      voice: "Kore",
      style: "urgent",
      fast: true,
    });
    expect(direct?.equals(wavBytes)).toBe(true);
    expect((interactionsCreate.mock.calls[1][0] as { model: string }).model).toBe(
      "gemini-3.8-flash-lite-tts"
    );
  });
});
