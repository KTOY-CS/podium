import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../server/app.js";
import { DemoBrain } from "../../../server/brain/demo.js";
import { SchemaError } from "../../../server/brain/gemini.js";
import type { Brain } from "../../../server/brain/types.js";
import type { GenAIClientLike } from "../../../server/lib/client.js";

describe("Express API routes", () => {
  it("serves all core endpoints cleanly with DemoBrain", async () => {
    const app = createApp({ brain: new DemoBrain() });

    const topicRes = await request(app).post("/api/topic").send({ scenarioId: "pitch" });
    expect(topicRes.status).toBe(200);
    expect(topicRes.body.topic).toBeTruthy();

    const winRes = await request(app).post("/api/window").send({
      audioBase64: "UklGRg==",
      startSec: 0,
      endSec: 6,
      topic: topicRes.body.topic,
      wordOfDay: topicRes.body.wordOfDay,
    });
    expect(winRes.status).toBe(200);
    expect(winRes.body.reactions).toHaveLength(3);

    const cbRes = await request(app)
      .post("/api/curveball")
      .send({ topic: "Boots", cameraOn: false });
    expect(cbRes.status).toBe(200);
    expect(cbRes.body.kind).toBe("verbal");

    const qRes = await request(app)
      .post("/api/question")
      .send({
        topic: "Boots",
        transcript: "I hiked up a mountain.",
        finalAttention: { tan: 40, mei: 60, rose: 70 },
      });
    expect(qRes.status).toBe(200);
    expect(qRes.body.personaId).toBe("tan");

    const evalRes = await request(app).post("/api/evaluate").send({
      topic: "Boots",
      durationSec: 12,
      timerSec: 12,
      speakingSec: 10,
      wpm: 140,
      windows: [winRes.body],
    });
    expect(evalRes.status).toBe(200);
    expect(evalRes.body.scorecard).toHaveLength(8);

    const speechRes = await request(app).post("/api/reverse/speech").send({});
    expect(speechRes.status).toBe(200);
    expect(speechRes.body.flaws).toHaveLength(4);

    const gradeRes = await request(app).post("/api/reverse/grade").send({
      speech: speechRes.body,
      evaluatorTranscript: "Good opening, cut the filler and tangent.",
    });
    expect(gradeRes.status).toBe(200);
    expect(typeof gradeRes.body.score).toBe("number");

    const retakeRes = await request(app).post("/api/retake").send({
      topic: "Boots",
      quote: "Um, my guide glanced at the leather",
      point: "Trim opening filler",
      howTo: "Pause one beat instead of saying um",
      contextTranscript: "Last October I stood at Mount Kinabalu.",
    });
    expect(retakeRes.status).toBe(200);
    expect(retakeRes.body.betterVersion).toBeTruthy();

    const compareRes = await request(app).post("/api/retake/compare").send({
      original: { transcript: "Um hello", fillers: 2, wpm: 120, longestPauseSec: 1 },
      retake: { transcript: "Hello", fillers: 0, wpm: 140, longestPauseSec: 1.5 },
    });
    expect(compareRes.status).toBe(200);
    expect(compareRes.body.verdict).toBeTruthy();

    const audRes = await request(app)
      .post("/api/audience")
      .send({ description: "Three tough angel investors" });
    expect(audRes.status).toBe(200);
    expect(audRes.body.personas).toHaveLength(3);

    // DemoBrain TTS -> 204
    const ttsRes = await request(app)
      .post("/api/tts")
      .send({ text: "Hello room", voice: "Charon" });
    expect(ttsRes.status).toBe(204);

    // Live token without client -> wsRelayPath fallback
    const liveRes = await request(app)
      .post("/api/live-token")
      .send({ mode: "stage", topic: "Boots" });
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.wsRelayPath).toBe("/ws/live");
    expect(liveRes.body.model).toBe("gemini-3.8-live");
  });

  it("returns HTTP 200 fallbackWindow when brain.window throws (Lesson 6)", async () => {
    const demo = new DemoBrain();
    const failingBrain: Brain = {
      ...demo,
      name: "gemini",
      topic: demo.topic.bind(demo),
      curveball: demo.curveball.bind(demo),
      question: demo.question.bind(demo),
      evaluate: demo.evaluate.bind(demo),
      flawedSpeech: demo.flawedSpeech.bind(demo),
      grade: demo.grade.bind(demo),
      retake: demo.retake.bind(demo),
      retakeCompare: demo.retakeCompare.bind(demo),
      audience: demo.audience.bind(demo),
      tts: demo.tts.bind(demo),
      window: async () => {
        throw new Error("Upstream timeout");
      },
    };

    const app = createApp({ brain: failingBrain });
    const res = await request(app).post("/api/window").send({
      audioBase64: "UklGRg==",
      startSec: 6,
      endSec: 12,
      topic: "Boots",
    });

    expect(res.status).toBe(200);
    expect(res.body.fallback).toBe(true);
    expect(res.body.error).toBe("Upstream timeout");
    expect(res.body.startSec).toBe(6);
    expect(res.body.endSec).toBe(12);
  });

  it("returns 400 on invalid TTS voice or bad payload, 200 audio/wav on TTS hit, and 502 on SchemaError", async () => {
    const demo = new DemoBrain();
    const customBrain: Brain = {
      ...demo,
      name: "gemini",
      topic: async () => {
        throw new SchemaError("Invalid JSON from model");
      },
      window: demo.window.bind(demo),
      curveball: demo.curveball.bind(demo),
      question: demo.question.bind(demo),
      evaluate: demo.evaluate.bind(demo),
      flawedSpeech: demo.flawedSpeech.bind(demo),
      grade: demo.grade.bind(demo),
      retake: demo.retake.bind(demo),
      retakeCompare: demo.retakeCompare.bind(demo),
      audience: demo.audience.bind(demo),
      tts: async () => Buffer.from("RIFFxxxxWAVEfmt "),
    };

    const app = createApp({ brain: customBrain });

    const badVoice = await request(app)
      .post("/api/tts")
      .send({ text: "Hi", voice: "NotAnAllowedVoice" });
    expect(badVoice.status).toBe(400);

    const okTts = await request(app)
      .post("/api/tts")
      .send({ text: "Hi", voice: "Charon" });
    expect(okTts.status).toBe(200);
    expect(okTts.headers["content-type"]).toContain("audio/wav");

    const badSchema = await request(app).post("/api/topic").send({});
    expect(badSchema.status).toBe(502);
  });

  it("mints ephemeral live token when authTokens.create succeeds and enforces rate limit", async () => {
    const fakeClient: GenAIClientLike = {
      interactions: { create: vi.fn() },
      authTokens: {
        create: vi.fn().mockResolvedValue({
          name: "auth_tokens/ephemeral-123",
          expireTime: "2026-12-05T13:00:00Z",
        }),
      },
    };

    const app = createApp({
      brain: new DemoBrain(),
      client: fakeClient,
      rateLimitPerMin: 2,
    });

    const r1 = await request(app).post("/api/live-token").send({
      mode: "hotseat",
      personaId: "tan",
      topic: "Boots",
      openingQuestion: "Give me one concrete metric?",
    });
    expect(r1.status).toBe(200);
    expect(r1.body.token).toBe("auth_tokens/ephemeral-123");
    expect(r1.body.model).toBe("gemini-3.8-live-extended-thinking");

    const r2 = await request(app).get("/api/health");
    expect(r2.status).toBe(200);

    const r3 = await request(app).get("/api/health");
    expect(r3.status).toBe(429);
  });
});
