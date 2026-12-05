import { z } from "zod/v4";
import {
  AREAS,
  AudienceProfileZ,
  CurveballModelZ,
  EvaluationModelZ,
  FlawedSpeechZ,
  GradeModelZ,
  QuestionModelZ,
  RetakeCompareModelZ,
  RetakeModelZ,
  TopicModelZ,
  WindowModelZ,
  toGeminiSchema,
  type AudienceProfile,
  type CurveballModel,
  type CurveballRequest,
  type EvaluateRequest,
  type Evaluation,
  type EvaluationModel,
  type FlawedSpeech,
  type GradeRequest,
  type GradeResult,
  type QuestionModel,
  type QuestionRequest,
  type RetakeCompareModel,
  type RetakeCompareRequest,
  type RetakeModel,
  type RetakeRequest,
  type ScenarioId,
  type TopicModel,
  type TtsRequest,
  type WindowRequest,
  type WindowResult,
} from "../../shared/schemas.js";
import {
  pcmBytesToWav,
  type DecisionAnswerLike,
  type GenAIClientLike,
  type InteractionResponseLike,
} from "../lib/client.js";
import type { PodiumEnv } from "../lib/env.js";
import { postEvaluation, postGrade, postWindow } from "../lib/post.js";
import {
  audiencePrompt,
  curveballPrompt,
  evaluatePrompt,
  flawedSpeechPrompt,
  gradePrompt,
  questionPrompt,
  retakeComparePrompt,
  retakePrompt,
  topicPrompt,
  windowPrompt,
} from "../prompts/index.js";
import type { Brain } from "./types.js";

export class SchemaError extends Error {
  readonly causeDetail?: string;

  constructor(message: string, causeDetail?: string) {
    super(message);
    this.name = "SchemaError";
    this.causeDetail = causeDetail;
  }
}

type InputPart =
  | { type: "text"; text: string; annotations?: unknown[] }
  | { type: "audio"; data: string; mime_type: string }
  | { type: "image"; data: string; mime_type: string };

interface StructuredCallOptions<T extends z.ZodType> {
  model: string;
  system: string;
  input: string | InputPart[];
  schema: T;
  timeoutMs?: number;
  thinkingLevel?: "minimal" | "low" | "medium";
}

function extractOutputText(res: InteractionResponseLike): string {
  if (typeof res.output_text === "string" && res.output_text.trim().length > 0) {
    return res.output_text.trim();
  }
  if (Array.isArray(res.outputs)) {
    const texts = res.outputs
      .filter((p) => typeof p.text === "string" && p.text.trim().length > 0)
      .map((p) => p.text!.trim());
    if (texts.length > 0) {
      return texts.join("\n");
    }
  }
  return "";
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function isThinkingRejectedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("thinking") ||
    msg.includes("generation_config") ||
    msg.includes("unknown name")
  );
}

function isModelUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("404") ||
    msg.includes("no longer available") ||
    msg.includes("not found") ||
    msg.includes("deprecated")
  );
}

function parseSampleRateFromMime(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 24000;
}

function expectedScoreFromAnswer(answer: DecisionAnswerLike | undefined): number | null {
  if (!answer) return null;
  if (answer.probabilities && Object.keys(answer.probabilities).length > 0) {
    let totalProb = 0;
    let weighted = 0;
    for (const [k, prob] of Object.entries(answer.probabilities)) {
      const idx = Number(k);
      if (Number.isFinite(idx) && Number.isFinite(prob)) {
        weighted += (idx + 1) * prob;
        totalProb += prob;
      }
    }
    if (totalProb > 0) {
      return Math.max(1, Math.min(5, weighted / totalProb));
    }
  }
  if (typeof answer.score === "number" && Number.isFinite(answer.score)) {
    return Math.max(1, Math.min(5, answer.score + 1));
  }
  return null;
}

export class GeminiBrain implements Brain {
  readonly name = "gemini" as const;
  private readonly noThinkingModels = new Set<string>();
  private readonly modelFallbacks = new Map<string, string>();

  constructor(
    private readonly client: GenAIClientLike,
    private readonly env: Pick<
      PodiumEnv,
      | "GEMINI_FAST_MODEL"
      | "GEMINI_EVAL_MODEL"
      | "GEMINI_DECISION_MODEL"
      | "GEMINI_TTS_MODEL"
      | "GEMINI_TTS_FAST_MODEL"
      | "GEMINI_API_VERSION"
    >
  ) {}

  private resolveModel(model: string): string {
    return this.modelFallbacks.get(model) ?? model;
  }

  private nextFallbackModel(failedModel: string): string | null {
    if (failedModel !== this.env.GEMINI_FAST_MODEL) {
      return this.env.GEMINI_FAST_MODEL;
    }
    return null;
  }

  private async callInteraction(
    params: Record<string, unknown>,
    requestedModel: string,
    timeoutMs: number,
    thinkingLevel?: "minimal" | "low" | "medium"
  ): Promise<InteractionResponseLike> {
    const model = this.resolveModel(requestedModel);
    const activeParams = { ...params, model };
    const includeThinking =
      Boolean(thinkingLevel) && !this.noThinkingModels.has(model);

    const payload = includeThinking
      ? {
          ...activeParams,
          generation_config: {
            thinking_level: thinkingLevel,
          },
        }
      : activeParams;

    try {
      return await this.client.interactions.create(payload, {
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (includeThinking && isThinkingRejectedError(err)) {
        this.noThinkingModels.add(model);
        return await this.client.interactions.create(activeParams, {
          signal: AbortSignal.timeout(timeoutMs),
        });
      }
      if (isModelUnavailableError(err)) {
        const fallback = this.nextFallbackModel(model);
        if (fallback && fallback !== model) {
          this.modelFallbacks.set(requestedModel, fallback);
          return await this.callInteraction(
            params,
            fallback,
            timeoutMs,
            thinkingLevel
          );
        }
      }
      throw err;
    }
  }

  private async structuredJson<T extends z.ZodType>(
    opts: StructuredCallOptions<T>
  ): Promise<z.infer<T>> {
    const jsonSchema = toGeminiSchema(opts.schema);
    const timeoutMs = opts.timeoutMs ?? 20_000;

    let lastError = "Empty or invalid JSON response";
    let currentInput: string | InputPart[] = opts.input;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const res = await this.callInteraction(
        {
          model: opts.model,
          system_instruction: opts.system,
          input: currentInput,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: jsonSchema,
          },
        },
        opts.model,
        timeoutMs,
        opts.thinkingLevel
      );

      const rawText = stripJsonFences(extractOutputText(res));
      try {
        const parsed = JSON.parse(rawText);
        const validated = opts.schema.safeParse(parsed);
        if (validated.success) {
          return validated.data;
        }
        lastError = z.prettifyError(validated.error);
      } catch (parseErr) {
        lastError =
          parseErr instanceof Error ? parseErr.message : String(parseErr);
      }

      // Retry once feeding back the schema/parse error (Lesson 12)
      const feedback = `Your previous JSON output failed validation with this error:\n${lastError}\nReturn ONLY valid JSON matching the required schema.`;
      if (typeof opts.input === "string") {
        currentInput = `${opts.input}\n\n${feedback}`;
      } else {
        currentInput = [...opts.input, { type: "text", text: feedback }];
      }
    }

    throw new SchemaError(
      `Model ${opts.model} returned invalid structured JSON after retry.`,
      lastError
    );
  }

  private async fetchDecisionScores(
    req: EvaluateRequest
  ): Promise<Record<string, DecisionAnswerLike> | null> {
    if (!this.client.decisions) {
      return null;
    }

    const transcript = req.windows
      .map((w) => w.transcript)
      .filter(Boolean)
      .join(" ")
      .trim();

    if (!transcript) {
      return null;
    }

    const questions: Record<string, unknown> = {};
    AREAS.forEach((area, idx) => {
      const effectiveArea =
        !req.cameraOn && area === "Stage Presence & Body Language"
          ? "Vocal Presence & Composure"
          : area;
      questions[`area_${idx}`] = {
        type: "score",
        instructions: `Rate the speaker's "${effectiveArea}" on a 1 to 5 public speaking rubric.`,
        criteria: [
          "1 - Needs major work; missing or distracting",
          "2 - Below average; noticeable gaps",
          "3 - Competent baseline; clear with minor rough spots",
          "4 - Strong, engaging, and intentional",
          "5 - Standout, memorable mastery",
        ],
      };
    });

    const contextSummary = `Topic: ${req.topic}\nDuration: ${req.durationSec.toFixed(1)}s | WPM: ${Math.round(req.wpm)} | Camera: ${req.cameraOn ? "ON" : "OFF"}\nTranscript:\n${transcript}`;

    try {
      const modelName = this.env.GEMINI_DECISION_MODEL.startsWith("models/")
        ? this.env.GEMINI_DECISION_MODEL
        : `models/${this.env.GEMINI_DECISION_MODEL}`;

      const res = await this.client.decisions.create(
        {
          model: modelName,
          input: contextSummary,
          questions,
        },
        this.env.GEMINI_API_VERSION || "v1beta",
        { signal: AbortSignal.timeout(3_500) }
      );

      return res.answers ?? null;
    } catch {
      return null;
    }
  }

  private applyDecisionScores(
    evalModel: EvaluationModel,
    answers: Record<string, DecisionAnswerLike> | null
  ): { model: EvaluationModel; calibrated: boolean } {
    if (!answers) {
      return { model: evalModel, calibrated: false };
    }

    const calibratedScores: number[] = [];
    const rowByArea = new Map(evalModel.scorecard.map((r) => [r.area, r]));

    const updatedScorecard = AREAS.map((area, idx) => {
      const existing = rowByArea.get(area) ?? {
        area,
        score: 3,
        note: "Solid baseline.",
      };
      const decisionScore = expectedScoreFromAnswer(answers[`area_${idx}`]);
      if (decisionScore !== null) {
        calibratedScores.push(decisionScore);
        const blended = Math.round((existing.score + decisionScore) / 2);
        return {
          ...existing,
          score: Math.max(1, Math.min(5, blended)),
        };
      }
      return existing;
    });

    if (calibratedScores.length === 0) {
      return { model: evalModel, calibrated: false };
    }

    const avg1to5 =
      calibratedScores.reduce((a, b) => a + b, 0) / calibratedScores.length;
    const decisionOverall = Math.round(((avg1to5 - 1) / 4) * 100);
    const blendedOverall = Math.round(
      (evalModel.overallScore + decisionOverall) / 2
    );

    return {
      model: {
        ...evalModel,
        overallScore: Math.max(0, Math.min(100, blendedOverall)),
        scorecard: updatedScorecard,
      },
      calibrated: true,
    };
  }

  async topic(scenarioId: ScenarioId = "club"): Promise<TopicModel> {
    const { system, user } = topicPrompt(scenarioId);
    return this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input: user,
      schema: TopicModelZ,
      timeoutMs: 15_000,
    });
  }

  async window(req: WindowRequest): Promise<WindowResult> {
    const { system, user } = windowPrompt(req);
    const input: InputPart[] = [
      { type: "text", text: user },
      { type: "audio", data: req.audioBase64, mime_type: "audio/wav" },
    ];
    if (req.frameStripBase64 && req.frameStripBase64.length > 0) {
      input.push({
        type: "image",
        data: req.frameStripBase64,
        mime_type: "image/jpeg",
      });
    }

    const modelOut = await this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input,
      schema: WindowModelZ,
      timeoutMs: 15_000,
    });

    return postWindow(modelOut, req);
  }

  async curveball(req: CurveballRequest): Promise<CurveballModel> {
    const { system, user } = curveballPrompt(req);
    const result = await this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input: user,
      schema: CurveballModelZ,
      timeoutMs: 12_000,
    });
    if (!req.cameraOn && result.kind === "physical") {
      return { ...result, kind: "verbal" };
    }
    return result;
  }

  async question(req: QuestionRequest): Promise<QuestionModel> {
    const { system, user } = questionPrompt(req);
    return this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input: user,
      schema: QuestionModelZ,
      timeoutMs: 15_000,
    });
  }

  async evaluate(req: EvaluateRequest): Promise<Evaluation> {
    const { system, user } = evaluatePrompt(req);
    const hasTranscript = req.windows.some((w) => w.transcript.trim().length > 0);
    const input: InputPart[] = [{ type: "text", text: user }];
    // Only upload full raw WAV if no window transcripts exist; otherwise text + measured telemetry is 4x faster
    if (!hasTranscript && req.speechWavBase64 && req.durationSec < 480) {
      input.push({
        type: "audio",
        data: req.speechWavBase64,
        mime_type: "audio/wav",
      });
    }

    const evalModel =
      this.env.GEMINI_EVAL_MODEL === "gemini-4-argon"
        ? this.env.GEMINI_FAST_MODEL
        : this.env.GEMINI_EVAL_MODEL;

    const rawEvalPromise = this.structuredJson({
      model: evalModel,
      system,
      input,
      schema: EvaluationModelZ,
      timeoutMs: 25_000,
      thinkingLevel: "minimal",
    });

    const decisionPromise = this.fetchDecisionScores(req);

    const [rawEval, decisionScores] = await Promise.all([
      rawEvalPromise,
      decisionPromise,
    ]);

    const { model: maybeCalibrated, calibrated } = this.applyDecisionScores(
      rawEval,
      decisionScores
    );

    return postEvaluation(maybeCalibrated, req, calibrated);
  }

  async flawedSpeech(): Promise<FlawedSpeech> {
    const { system, user } = flawedSpeechPrompt();
    return this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input: user,
      schema: FlawedSpeechZ,
      timeoutMs: 20_000,
    });
  }

  async grade(req: GradeRequest): Promise<GradeResult> {
    const { system, user } = gradePrompt(req);
    const input: InputPart[] = [{ type: "text", text: user }];
    if (req.evaluatorWavBase64) {
      input.push({
        type: "audio",
        data: req.evaluatorWavBase64,
        mime_type: "audio/wav",
      });
    }

    const modelOut = await this.structuredJson({
      model: this.env.GEMINI_EVAL_MODEL,
      system,
      input,
      schema: GradeModelZ,
      timeoutMs: 30_000,
    });

    return postGrade(modelOut, req.speech);
  }

  async retake(req: RetakeRequest): Promise<RetakeModel> {
    const { system, user } = retakePrompt(req);
    return this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input: user,
      schema: RetakeModelZ,
      timeoutMs: 15_000,
    });
  }

  async retakeCompare(req: RetakeCompareRequest): Promise<RetakeCompareModel> {
    const { system, user } = retakeComparePrompt(req);
    return this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input: user,
      schema: RetakeCompareModelZ,
      timeoutMs: 15_000,
    });
  }

  async audience(description: string): Promise<AudienceProfile> {
    const { system, user } = audiencePrompt(description);
    return this.structuredJson({
      model: this.env.GEMINI_FAST_MODEL,
      system,
      input: user,
      schema: AudienceProfileZ,
      timeoutMs: 20_000,
    });
  }

  async tts(req: TtsRequest): Promise<Buffer | null> {
    const model = req.fast
      ? this.env.GEMINI_TTS_FAST_MODEL
      : this.env.GEMINI_TTS_MODEL;

    const res = await this.client.interactions.create(
      {
        model,
        response_modalities: ["audio"],
        generation_config: {
          speech_config: [{ voice: req.voice, language: "en-US" }],
        },
        input: [
          {
            type: "user_input",
            content: [
              {
                type: "text",
                text: req.text,
                annotations: [
                  {
                    type: "speech_metadata",
                    speaker: req.voice,
                    style: req.style,
                  },
                ],
              },
            ],
          },
        ],
      },
      { signal: AbortSignal.timeout(20_000) }
    );

    let audioPart =
      res.output_audio &&
      typeof res.output_audio.data === "string" &&
      res.output_audio.data.length > 0
        ? res.output_audio
        : undefined;

    if (!audioPart && Array.isArray(res.steps)) {
      for (const step of res.steps) {
        if (step.type === "model_output" && Array.isArray(step.content)) {
          const found = step.content.find(
            (p) =>
              p.type === "audio" &&
              typeof p.data === "string" &&
              p.data.length > 0
          );
          if (found) {
            audioPart = found;
            break;
          }
        }
      }
    }

    if (!audioPart && Array.isArray(res.outputs)) {
      audioPart = res.outputs.find(
        (p) =>
          p.type === "audio" && typeof p.data === "string" && p.data.length > 0
      );
    }

    if (!audioPart?.data) {
      return null;
    }

    const rawBytes = Buffer.from(audioPart.data, "base64");
    const mime = audioPart.mime_type?.toLowerCase() ?? "audio/wav";
    if (mime.startsWith("audio/l16")) {
      const sampleRate =
        audioPart.sample_rate ?? parseSampleRateFromMime(audioPart.mime_type);
      const channels = audioPart.channels ?? 1;
      return pcmBytesToWav(rawBytes, sampleRate, channels, 16);
    }

    return rawBytes;
  }
}
