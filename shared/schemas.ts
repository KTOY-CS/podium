import { z } from "zod/v4";

export const PERSONA_IDS = ["tan", "mei", "rose"] as const;
export type PersonaId = (typeof PERSONA_IDS)[number];
export const PersonaIdZ = z.enum(PERSONA_IDS);

export const MOODS = [
  "neutral",
  "engaged",
  "impressed",
  "amused",
  "confused",
  "sceptical",
  "bored",
  "distracted",
] as const;
export type Mood = (typeof MOODS)[number];
export const MoodZ = z.enum(MOODS);

export const BODY_ACTS = [
  "none",
  "open_arms",
  "finger_count",
  "lean_in",
  "dramatic_act_out",
  "nod_emphasis",
  "reading_notes",
  "crossed_arms",
  "touching_face",
  "off_frame",
] as const;
export type BodyAct = (typeof BODY_ACTS)[number];
export const BodyActZ = z.enum(BODY_ACTS);

export const SCENARIO_IDS = [
  "club",
  "hackathon",
  "pitch",
  "hotseat",
  "toast",
  "boardroom",
  "classroom",
  "press",
] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];
export const ScenarioIdZ = z.enum(SCENARIO_IDS);

export const PRESET_IDS = [
  "tableTopics",
  "pitch",
  "prepared",
  "evaluation",
] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export const PresetIdZ = z.enum(PRESET_IDS);

export const AREAS = [
  "Opening Hook",
  "Structure & Flow",
  "Evidence & Specificity",
  "Vocal Variety & Pace",
  "Stage Presence & Body Language",
  "Audience Connection",
  "Clarity & Concision",
  "Closing Impact",
] as const;
export type AreaName = (typeof AREAS)[number];
export const AreaNameZ = z.enum(AREAS);

export const ALLOWED_VOICES = [
  "Charon",
  "Leda",
  "Sulafat",
  "Kore",
  "Puck",
  "Fenrir",
  "Aoede",
  "Orus",
  "Zephyr",
  "Gacrux",
  "Sadachbia",
  "Schedar",
  "Algenib",
  "Vindemiatrix",
  "Laomedeia",
  "Sadaltager",
  "Rasalgethi",
] as const;
export type VoiceName = (typeof ALLOWED_VOICES)[number];
export const VoiceNameZ = z.enum(ALLOWED_VOICES);

export type VoiceGender = "male" | "female";

export const VOICE_GENDER: Record<VoiceName, VoiceGender> = {
  Charon: "male",
  Puck: "male",
  Fenrir: "male",
  Orus: "male",
  Sadachbia: "male",
  Schedar: "male",
  Algenib: "male",
  Sadaltager: "male",
  Rasalgethi: "male",
  Leda: "female",
  Sulafat: "female",
  Kore: "female",
  Aoede: "female",
  Zephyr: "female",
  Gacrux: "female",
  Vindemiatrix: "female",
  Laomedeia: "female",
};

export const Base64Z = z
  .string()
  .regex(/^[A-Za-z0-9+/=]*$/, "Must be valid base64");

export const HexColorZ = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Must be a #RRGGBB hex color");

export const AudiencePersonaSlotZ = z.object({
  slot: PersonaIdZ.describe("Internal slot id: tan, mei, or rose"),
  name: z.string().min(1).max(24).describe("Listener display name"),
  role: z.string().min(1).max(40).describe("Short role title"),
  wants: z.string().min(1).max(70).describe("What wins this listener over"),
  loses: z.string().min(1).max(70).describe("What loses this listener"),
  sheet: z
    .string()
    .min(1)
    .max(900)
    .describe("Full persona prompt sheet for Gemini"),
  voice: VoiceNameZ.describe("Allowed Gemini 3.8 TTS voice name"),
  colors: z.object({
    top: HexColorZ.describe("Clothing top hex color"),
    accent: HexColorZ.describe("Accent/tie/lanyard hex color"),
    hair: HexColorZ.describe("Hair hex color"),
  }),
});
export type AudiencePersonaSlot = z.infer<typeof AudiencePersonaSlotZ>;

export const AudienceProfileZ = z
  .object({
    room: z
      .string()
      .min(1)
      .max(120)
      .describe("Short description of the speaking room"),
    personas: z
      .array(AudiencePersonaSlotZ)
      .length(3)
      .describe("Exactly three personas, one each for tan, mei, and rose"),
  })
  .refine(
    (profile) => new Set(profile.personas.map((p) => p.slot)).size === 3,
    { message: "AudienceProfile must contain unique slots tan, mei, and rose" }
  );
export type AudienceProfile = z.infer<typeof AudienceProfileZ>;

export const AudienceRequestZ = z.object({
  description: z.string().trim().min(3).max(120),
});
export type AudienceRequest = z.infer<typeof AudienceRequestZ>;

export const MotionSummaryZ = z.object({
  avgEnergy: z.number().min(0).max(1),
  peakEnergy: z.number().min(0).max(1),
  frozenSec: z.number().min(0),
  leanInDetected: z.boolean(),
  offFrameDetected: z.boolean(),
});
export type MotionSummary = z.infer<typeof MotionSummaryZ>;

export const WindowRequestZ = z.object({
  audioBase64: Base64Z.min(1),
  frameStripBase64: Base64Z.optional(),
  motionSummary: MotionSummaryZ.optional(),
  startSec: z.number().min(0),
  endSec: z.number().positive(),
  phase: z.enum(["speech", "answer", "reverse", "retake"]).default("speech"),
  topic: z.string().min(1).max(400),
  wordOfDay: z.string().max(80).default(""),
  scenarioId: ScenarioIdZ.default("club"),
  activeTwist: z.string().max(240).optional(),
  recentTranscript: z.string().max(2000).default(""),
  audienceProfile: AudienceProfileZ.optional(),
});
export type WindowRequest = z.infer<typeof WindowRequestZ>;

export const ModelFillerZ = z.object({
  word: z
    .string()
    .min(1)
    .max(24)
    .describe("Exact vocalized filler sound heard (e.g. um, uh, er, ah, hmm)"),
  offsetSec: z
    .number()
    .min(0)
    .describe("Seconds from the start of this clip where the filler occurred"),
});

export const PersonaReactionZ = z.object({
  personaId: PersonaIdZ.describe("Listener id: tan, mei, or rose"),
  delta: z
    .number()
    .int()
    .min(-18)
    .max(18)
    .describe("Attention shift for this clip (-18 to +18)"),
  mood: MoodZ.describe("Current listener mood"),
  stageBubble: z
    .string()
    .max(60)
    .describe(
      "Empty string unless a vivid reaction occurred; max 5 punchy words for stage peripheral glance"
    ),
  innerThought: z
    .string()
    .max(140)
    .describe(
      "6 to 14 words capturing what the listener is secretly thinking for the Review timeline"
    ),
});
export type PersonaReaction = z.infer<typeof PersonaReactionZ>;

export const WindowModelZ = z.object({
  transcript: z
    .string()
    .describe(
      "Verbatim speech in this clip including all um/uh/er/ah/hmm filler sounds; empty string if silent"
    ),
  fillers: z
    .array(ModelFillerZ)
    .describe("Every vocalized filler heard in the audio clip"),
  bodyAct: BodyActZ.describe(
    "Primary physical gesture or posture observed across the 3-frame webcam strip, or 'none' if no strip"
  ),
  bodyNote: z
    .string()
    .max(100)
    .describe(
      "Short 3-8 word description of what the speaker did physically, or empty string"
    ),
  eyeContact: z
    .boolean()
    .describe(
      "True if speaker looked toward the camera in at least 2 of 3 frames; false if looking away/down or no camera"
    ),
  jokeLanded: z
    .boolean()
    .describe(
      "True only if intentional verbal or physical humor genuinely landed in a non-silent clip"
    ),
  reactions: z
    .array(PersonaReactionZ)
    .length(3)
    .describe("Exactly three in-character reactions for tan, mei, and rose"),
});
export type WindowModel = z.infer<typeof WindowModelZ>;

export interface FillerMoment {
  word: string;
  timeSec: number;
}

export interface WindowResult {
  startSec: number;
  endSec: number;
  transcript: string;
  fillers: FillerMoment[];
  wordOfDayUses: number;
  bodyAct: BodyAct;
  bodyNote: string;
  eyeContact: boolean;
  jokeLanded: boolean;
  reactions: PersonaReaction[];
  fallback?: boolean;
  error?: string;
}

export const TopicRequestZ = z.object({
  scenarioId: ScenarioIdZ.default("club"),
});
export type TopicRequest = z.infer<typeof TopicRequestZ>;

export const TopicModelZ = z.object({
  topic: z
    .string()
    .min(5)
    .max(240)
    .describe("Fresh, relatable speaking prompt (12-22 words)"),
  wordOfDay: z
    .string()
    .min(1)
    .max(60)
    .describe("Memorable word or key phrase to weave into the speech"),
  meaning: z
    .string()
    .min(3)
    .max(160)
    .describe("Plain 6-12 word meaning or usage hint"),
});
export type TopicModel = z.infer<typeof TopicModelZ>;

export const CurveballRequestZ = z.object({
  topic: z.string().min(1).max(400),
  cameraOn: z.boolean().default(true),
  scenarioId: ScenarioIdZ.default("club"),
});
export type CurveballRequest = z.infer<typeof CurveballRequestZ>;

export const CurveballModelZ = z.object({
  kind: z
    .enum(["verbal", "physical"])
    .describe(
      "Whether this is a verbal twist or a physical webcam body-acting challenge"
    ),
  text: z
    .string()
    .min(5)
    .max(160)
    .describe("Crisp 1-sentence curveball twist (max 14 words)"),
});
export type CurveballModel = z.infer<typeof CurveballModelZ>;

export const QuestionRequestZ = z.object({
  topic: z.string().min(1).max(400),
  transcript: z.string().max(20000),
  finalAttention: z.record(PersonaIdZ, z.number().min(0).max(100)),
  scenarioId: ScenarioIdZ.default("club"),
  audienceProfile: AudienceProfileZ.optional(),
});
export type QuestionRequest = z.infer<typeof QuestionRequestZ>;

export const QuestionModelZ = z.object({
  personaId: PersonaIdZ.describe(
    "The persona raising a hand (typically lowest final attention)"
  ),
  question: z
    .string()
    .min(5)
    .max(240)
    .describe(
      "Pointed 1-2 sentence in-character question; may include optional <throat-clearing>, <sigh>, or <short pause> tags"
    ),
});
export type QuestionModel = z.infer<typeof QuestionModelZ>;

export const PauseIntervalZ = z.object({
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  durationSec: z.number().min(0),
});
export type PauseInterval = z.infer<typeof PauseIntervalZ>;

export const AttentionSnapshotZ = z.object({
  timeSec: z.number().min(0),
  tan: z.number().min(0).max(100),
  mei: z.number().min(0).max(100),
  rose: z.number().min(0).max(100),
  vocalDb: z.number().optional(),
  motionEnergy: z.number().min(0).max(1).optional(),
});
export type AttentionSnapshot = z.infer<typeof AttentionSnapshotZ>;

export const EvaluateRequestZ = z.object({
  topic: z.string().min(1).max(400),
  wordOfDay: z.string().max(80).default(""),
  scenarioId: ScenarioIdZ.default("club"),
  presetId: PresetIdZ.default("tableTopics"),
  cameraOn: z.boolean().default(true),
  durationSec: z.number().min(0),
  timerSec: z.number().min(0),
  speakingSec: z.number().min(0),
  wpm: z.number().min(0),
  vocalDynamicRangeDb: z.number().min(0).default(0),
  windows: z.array(
    z.object({
      startSec: z.number().min(0),
      endSec: z.number().min(0),
      transcript: z.string(),
      fillers: z.array(
        z.object({ word: z.string(), timeSec: z.number().min(0) })
      ),
      wordOfDayUses: z.number().int().min(0),
      bodyAct: BodyActZ,
      bodyNote: z.string(),
      eyeContact: z.boolean(),
      jokeLanded: z.boolean(),
      reactions: z.array(PersonaReactionZ),
    })
  ),
  pauses: z.array(PauseIntervalZ).default([]),
  history: z.array(AttentionSnapshotZ).default([]),
  curveball: CurveballModelZ.optional(),
  question: QuestionModelZ.optional(),
  answerTranscript: z.string().max(8000).optional(),
  speechWavBase64: Base64Z.optional(),
  audienceProfile: AudienceProfileZ.optional(),
});
export type EvaluateRequest = z.infer<typeof EvaluateRequestZ>;

export const EvaluationNoteZ = z.object({
  kind: z
    .enum(["worked", "try", "close"])
    .describe("Note category: what worked, try next time, or closing takeaway"),
  quote: z
    .string()
    .describe(
      "Exact verbatim 4-14 word quote copied character-for-character from the transcript, or empty string if general"
    ),
  timestampSec: z
    .number()
    .min(0)
    .nullable()
    .describe("Seconds in the speech where this moment occurred, or null"),
  point: z.string().min(3).max(200).describe("Clear coaching observation"),
  howTo: z
    .string()
    .max(240)
    .describe("Concrete next-time action or phrasing tip"),
});
export type EvaluationNote = z.infer<typeof EvaluationNoteZ>;

export const ScorecardRowZ = z.object({
  area: AreaNameZ.describe("One of the 8 evaluation rubric areas"),
  score: z.number().int().min(1).max(5).describe("Score from 1 to 5"),
  note: z.string().min(3).max(160).describe("Concise 1-sentence justification"),
});
export type ScorecardRow = z.infer<typeof ScorecardRowZ>;

export const PersonaVerdictZ = z.object({
  personaId: PersonaIdZ.describe("Listener id: tan, mei, or rose"),
  verdict: z
    .string()
    .min(3)
    .max(220)
    .describe(
      "1-2 sentence spoken verdict in character; may include Gemini 3.8 TTS tags like <throat-clearing>, <laugh>, <sigh>, <short pause>"
    ),
});
export type PersonaVerdict = z.infer<typeof PersonaVerdictZ>;

export const EvaluationModelZ = z.object({
  headline: z
    .string()
    .min(5)
    .max(160)
    .describe("Crisp 8-14 word overall coaching headline"),
  overallScore: z
    .number()
    .int()
    .min(0)
    .max(100)
    .describe("Overall performance score 0..100"),
  notes: z
    .array(EvaluationNoteZ)
    .min(3)
    .max(8)
    .describe("4-6 grounded coaching notes covering worked, try, and close"),
  grammarian: z.object({
    bestPhrase: z.object({
      quote: z.string().describe("Best verbatim phrase from the speech"),
      why: z.string().describe("Why this phrasing landed well"),
    }),
    slips: z
      .array(
        z.object({
          quote: z.string().describe("Verbatim slip or awkward phrasing"),
          fix: z.string().describe("Cleaner alternative phrasing"),
        })
      )
      .max(4),
  }),
  scorecard: z
    .array(ScorecardRowZ)
    .length(8)
    .describe("Exactly 8 rows matching all 8 rubric AREAS"),
  audienceVerdicts: z
    .array(PersonaVerdictZ)
    .length(3)
    .describe("Spoken verdict for each persona (tan, mei, rose)"),
  curveballFeedback: z
    .string()
    .max(240)
    .nullable()
    .describe("How the speaker handled the curveball, or null if none"),
  qnaFeedback: z
    .string()
    .max(240)
    .nullable()
    .describe("How the speaker handled Q&A, or null if skipped"),
});
export type EvaluationModel = z.infer<typeof EvaluationModelZ>;

export interface HighlightMoment {
  timeSec: number;
  delta: number;
  label: string;
}

export interface Evaluation extends EvaluationModel {
  droppedClaims: number;
  calibratedByDecisionApi: boolean;
  peakMoment: HighlightMoment | null;
  cliffMoment: HighlightMoment | null;
}

export const FlawedSpeechZ = z.object({
  title: z.string().min(3).max(120),
  script: z.string().min(40).max(4000),
  flaws: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        evidence: z.string(),
        keywords: z.array(z.string()).min(1),
      })
    )
    .length(4),
  strengths: z.array(z.string()).length(2),
});
export type FlawedSpeech = z.infer<typeof FlawedSpeechZ>;

export const GradeRequestZ = z.object({
  speech: FlawedSpeechZ,
  evaluatorTranscript: z.string().max(12000),
  evaluatorWavBase64: Base64Z.optional(),
});
export type GradeRequest = z.infer<typeof GradeRequestZ>;

export const GradeModelZ = z.object({
  caughtFlawIds: z.array(z.string()),
  flawMatches: z.array(
    z.object({
      flawId: z.string(),
      caught: z.boolean(),
      whatUserSaid: z.string(),
    })
  ),
  openedWithCommend: z.boolean(),
  gaveHowTos: z.boolean(),
  closedWithEncouragement: z.boolean(),
  strengthsNoticed: z.number().int().min(0).max(2),
  coachingSummary: z.string().max(300),
});
export type GradeModel = z.infer<typeof GradeModelZ>;

export interface GradeResult extends GradeModel {
  score: number;
}

export const RetakeRequestZ = z.object({
  topic: z.string().min(1).max(400),
  quote: z.string().min(1).max(300),
  point: z.string().min(1).max(240),
  howTo: z.string().min(1).max(300),
  contextTranscript: z.string().min(1).max(3000),
});
export type RetakeRequest = z.infer<typeof RetakeRequestZ>;

export const RetakeModelZ = z.object({
  betterVersion: z
    .string()
    .min(10)
    .max(600)
    .describe("40-70 word rewrite applying the coaching tip in speaker's voice"),
  whatChanged: z
    .string()
    .min(3)
    .max(140)
    .describe("Under 20 words summarizing the improvement"),
});
export type RetakeModel = z.infer<typeof RetakeModelZ>;

export const RetakeCompareRequestZ = z.object({
  original: z.object({
    transcript: z.string(),
    fillers: z.number().int().min(0),
    wpm: z.number().min(0),
    longestPauseSec: z.number().min(0),
  }),
  retake: z.object({
    transcript: z.string(),
    fillers: z.number().int().min(0),
    wpm: z.number().min(0),
    longestPauseSec: z.number().min(0),
  }),
});
export type RetakeCompareRequest = z.infer<typeof RetakeCompareRequestZ>;

export const RetakeCompareModelZ = z.object({
  verdict: z
    .string()
    .min(3)
    .max(180)
    .describe("Under 25 words comparing the retake to the original"),
});
export type RetakeCompareModel = z.infer<typeof RetakeCompareModelZ>;

export const TtsRequestZ = z.object({
  text: z.string().min(1).max(2000),
  voice: VoiceNameZ,
  style: z.string().max(180).default("natural, clear speaking voice"),
  fast: z.boolean().default(false),
});
export type TtsRequest = z.infer<typeof TtsRequestZ>;

export const LiveTokenRequestZ = z.object({
  mode: z.enum(["stage", "hotseat"]),
  personaId: PersonaIdZ.optional(),
  topic: z.string().min(1).max(400),
  transcript: z.string().max(12000).optional(),
  openingQuestion: z.string().max(300).optional(),
  audienceProfile: AudienceProfileZ.optional(),
});
export type LiveTokenRequest = z.infer<typeof LiveTokenRequestZ>;

export const LiveTokenResponseZ = z.object({
  token: z.string().optional(),
  wsRelayPath: z.string().optional(),
  model: z.string(),
  expiresAt: z.string(),
});
export type LiveTokenResponse = z.infer<typeof LiveTokenResponseZ>;

export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = jsonSchema;
  return rest;
}
