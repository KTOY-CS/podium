import type {
  AttentionSnapshot,
  AudienceProfile,
  CurveballModel,
  FillerMoment,
  PauseInterval,
  PresetId,
  QuestionModel,
  ScenarioId,
  WindowResult,
} from "../../shared/schemas.js";

export type PracticeMode =
  | "tableTopics"
  | "prepared"
  | "elevator"
  | "rapidQna"
  | "storytelling";

export interface SessionConfig {
  mode: PracticeMode;
  scenarioId: ScenarioId;
  topic: string;
  wordOfDay: string;
  wordMeaning: string;
  presetId: PresetId;
  curveball: boolean;
  qna: boolean;
  camera: boolean;
  sounds: boolean;
  liveRoom: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
  audienceProfile?: AudienceProfile;
}

export interface SessionResult {
  config: SessionConfig;
  durationSec: number;
  timerSec: number;
  speakingSec: number;
  speechWindows: WindowResult[];
  answerWindows: WindowResult[];
  fillers: FillerMoment[];
  pauses: PauseInterval[];
  wpm: number;
  vocalDynamicRangeDb: number;
  history: AttentionSnapshot[];
  curveball?: CurveballModel;
  curveballTimeSec?: number;
  question?: QuestionModel;
  answerTranscript?: string;
  replayUrl: string | null;
  speechWavBase64?: string;
  lostWindows: number;
  source: "gemini" | "demo";
}

export interface PriorAttempt {
  topic: string;
  score: number;
  history: AttentionSnapshot[];
}
