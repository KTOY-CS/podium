import type {
  AudienceProfile,
  CurveballModel,
  CurveballRequest,
  EvaluateRequest,
  Evaluation,
  FlawedSpeech,
  GradeRequest,
  GradeResult,
  QuestionModel,
  QuestionRequest,
  RetakeCompareModel,
  RetakeCompareRequest,
  RetakeModel,
  RetakeRequest,
  ScenarioId,
  TopicModel,
  TtsRequest,
  WindowRequest,
  WindowResult,
} from "../../shared/schemas.js";

export interface Brain {
  readonly name: "gemini" | "demo";
  topic(scenarioId?: ScenarioId): Promise<TopicModel>;
  window(req: WindowRequest): Promise<WindowResult>;
  curveball(req: CurveballRequest): Promise<CurveballModel>;
  question(req: QuestionRequest): Promise<QuestionModel>;
  evaluate(req: EvaluateRequest): Promise<Evaluation>;
  flawedSpeech(): Promise<FlawedSpeech>;
  grade(req: GradeRequest): Promise<GradeResult>;
  retake(req: RetakeRequest): Promise<RetakeModel>;
  retakeCompare(req: RetakeCompareRequest): Promise<RetakeCompareModel>;
  audience(description: string): Promise<AudienceProfile>;
  tts(req: TtsRequest): Promise<Buffer | null>;
}
