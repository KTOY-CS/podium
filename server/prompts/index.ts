import {
  ALLOWED_VOICES,
  AREAS,
  PERSONA_IDS,
  type AudienceProfile,
  type CurveballRequest,
  type EvaluateRequest,
  type GradeRequest,
  type PersonaId,
  type QuestionRequest,
  type RetakeCompareRequest,
  type RetakeRequest,
  type ScenarioId,
  type VoiceName,
  type WindowRequest,
} from "../../shared/schemas.js";
import {
  AUDIENCE_RULES,
  EVALUATOR_VOICE,
  SCENARIO_NAMES,
  SPEAKER_VOICE,
  personaInfo,
  sheetsFor,
} from "./personas.js";

export interface PromptPair {
  system: string;
  user: string;
}

function formatClock(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function windowPrompt(req: WindowRequest): PromptPair {
  const hasImage = Boolean(req.frameStripBase64 && req.frameStripBase64.length > 0);
  const motionSummary = req.motionSummary
    ? `avg=${req.motionSummary.avgEnergy.toFixed(2)}, peak=${req.motionSummary.peakEnergy.toFixed(2)}, frozenSec=${req.motionSummary.frozenSec.toFixed(1)}, leanIn=${req.motionSummary.leanInDetected}, offFrame=${req.motionSummary.offFrameDetected}`
    : "unavailable";

  const system = `You are the real-time eyes and ears of a live three-person rehearsal audience watching a speaker on stage.
You hear the raw 6-second audio clip AND (when provided) see a 3-frame left-to-right webcam storyboard strip (start, middle, end of the 6 seconds).

Follow these rules strictly:
1. Verbatim transcription & expanded filler detection: transcribe every spoken word AND every vocalized hesitation or crutch filler ("um", "uh", "er", "erm", "ah", "hmm", "uhm", "like", "you know", "actually", "basically", "literally", "sort of", "kind of", "i mean", "well", "right" when used as verbal crutches) exactly where heard, with timestamps in seconds from the start of THIS clip (0.0 to 6.0). Never clean up fillers. If the clip is silent or background noise, return transcript "" and empty fillers.
2. Webcam body acting: inspect how the speaker moves across the 3 frames. Classify the primary physical action in \`bodyAct\`:
   - "open_arms": wide, welcoming, or expansive two-hand gesture
   - "finger_count": holding up fingers to enumerate points or clear emphasis gesture
   - "lean_in": leaning closer toward the camera/audience for intimacy or emphasis
   - "dramatic_act_out": physically acting out a scene, miming, shrugging, facepalming on a joke, or vivid facial acting
   - "nod_emphasis": confident head nod with eye contact
   - "reading_notes": eyes consistently looking down at a script/phone or off to a side monitor
   - "crossed_arms": closed-off folded arms or stiff defensive posture
   - "touching_face": nervous face/hair/neck touching
   - "off_frame": speaker stepped out of view, crouched out of frame, or camera covered
   - "none": neutral seated/standing speaking posture (or no image provided)
   Set \`eyeContact\` to true only when the speaker is looking toward the camera/room in at least 2 of the 3 frames.
3. Audience reactions — DIRECTLY REACT TO WHAT THE SPEAKER JUST SAID:
   - Return one reaction for each of the 3 listeners ("tan", "mei", "rose") staying 100% in character.
   - CRITICAL: Whenever \`transcript\` is non-empty, EVERY non-empty \`stageBubble\` and \`innerThought\` MUST directly reference a specific word, idea, example, claim, or physical gesture from THIS clip's transcript/frames. NEVER output generic filler remarks like "Ready to start?", "Slow setup!", "Let's begin", or off-topic chatter when the speaker is actively talking!
   - \`delta\`: integer -18 to +18 (0 if nothing notable changed). Reward concrete ideas, clear stories, physical acting, and vocal energy; gently penalize vague claims, note-reading, or filler clusters.
   - \`mood\`: one of the 8 allowed moods.
   - \`stageBubble\`: empty string "" unless a listener has a vivid, specific reaction to THIS clip; when non-empty, MAX 5 WORDS directly echoing or responding to what was just said/done (e.g., "Love that latency stat!", "Wait, explain that demo!", "Great open-hand emphasis!").
   - \`innerThought\`: 6 to 14 words referencing what the speaker just said or did, for the post-speech timeline replay.
4. Set \`jokeLanded\` to true ONLY if the speaker delivered genuine intentional humor or physical comedy that lands in a non-silent clip.`;

  const user = `Topic: "${req.topic}"
Key word/phrase to weave in: "${req.wordOfDay || "(none)"}"
Clip window: ${req.startSec}s to ${req.endSec}s (phase: ${req.phase})
Camera strip attached: ${hasImage} (local motion energy: ${motionSummary})
Active curveball/distraction: "${req.activeTwist || "(none)"}"
Recent context transcript (last 2 clips): "${req.recentTranscript || "(start of speech)"}"
Audience sheets:
${sheetsFor(req.audienceProfile)}`;

  return { system, user };
}

export function topicPrompt(scenarioId: ScenarioId = "club"): PromptPair {
  const scenarioName = SCENARIO_NAMES[scenarioId] ?? SCENARIO_NAMES.club;
  return {
    system:
      "You invent crisp, relatable impromptu speaking prompts with high emotional or practical stakes and one memorable word or phrase to weave in.",
    user: `Scenario room: ${scenarioName}. Generate one fresh speaking prompt (12-22 words) that anyone can jump into with a personal story or clear opinion, plus a fitting Word/Phrase of the Day and a plain 6-12 word meaning.`,
  };
}

export function curveballPrompt(req: CurveballRequest): PromptPair {
  const scenarioName = SCENARIO_NAMES[req.scenarioId] ?? SCENARIO_NAMES.club;
  const user = req.cameraOn
    ? `Scenario room: ${scenarioName}. Topic: '${req.topic}'. Create a 1-sentence stage curveball (max 14 words). 50% of the time make it a PHYSICAL stage challenge the speaker can act out on webcam (e.g., 'Your slides died—show us the scale with your hands!', 'Lean in close and deliver your next line like a secret!', 'Hold up three fingers and give us three rapid takeaways!'); 50% of the time make it a sharp audience twist. Set kind to "physical" or "verbal" accordingly.`
    : `Scenario room: ${scenarioName}. Topic: '${req.topic}'. Create a 1-sentence verbal twist (max 14 words) challenging the speaker to pivot, summarize, or address a sudden objection. Set kind to "verbal".`;

  return {
    system:
      "You throw fun, realistic mid-speech twists during a rehearsal to test composure and adaptability.",
    user,
  };
}

export function pickLowestAttentionPersona(
  finalAttention: Record<PersonaId, number>
): PersonaId {
  let chosen: PersonaId = "tan";
  let lowest = finalAttention.tan ?? 50;
  for (const id of PERSONA_IDS) {
    const val = finalAttention[id] ?? 50;
    if (val < lowest) {
      lowest = val;
      chosen = id;
    }
  }
  return chosen;
}

export function questionPrompt(req: QuestionRequest): PromptPair {
  const chosenId = pickLowestAttentionPersona(req.finalAttention);
  const info = personaInfo(req.audienceProfile);
  const asker = info[chosenId];

  return {
    system: `You are ${asker.name} (personaId "${chosenId}"), raising your hand right after a speaker finishes their talk.
Stay 100% in character using this persona sheet:
${asker.sheet}
Ask ONE pointed, in-character 1-2 sentence question referencing something specific the speaker said (or failed to prove). You may include at most one optional Gemini 3.8 TTS inline tag like <throat-clearing>, <sigh>, or <short pause>. Set personaId to "${chosenId}".`,
    user: `Topic: "${req.topic}"
Final attention scores: tan=${req.finalAttention.tan}, mei=${req.finalAttention.mei}, rose=${req.finalAttention.rose}
Speaker transcript:
"${req.transcript || "(speaker said very little)"}"`,
  };
}

export function evaluatePrompt(req: EvaluateRequest): PromptPair {
  const info = personaInfo(req.audienceProfile);
  const totalFillers = req.windows.reduce((sum, w) => sum + w.fillers.length, 0);
  const fillerBreakdown = new Map<string, number>();
  for (const w of req.windows) {
    for (const f of w.fillers) {
      const key = f.word.toLowerCase();
      fillerBreakdown.set(key, (fillerBreakdown.get(key) ?? 0) + 1);
    }
  }
  const fillerSummary =
    fillerBreakdown.size > 0
      ? [...fillerBreakdown.entries()].map(([k, v]) => `${k}x${v}`).join(", ")
      : "none";

  const wordOfDayCount = req.windows.reduce((sum, w) => sum + w.wordOfDayUses, 0);
  const bodyActs = req.windows
    .filter((w) => w.bodyAct !== "none")
    .map((w) => `[${formatClock(w.startSec)}] ${w.bodyAct}${w.bodyNote ? `: ${w.bodyNote}` : ""}`);
  const eyeContactPct =
    req.cameraOn && req.windows.length > 0
      ? Math.round(
          (req.windows.filter((w) => w.eyeContact).length / req.windows.length) *
            100
        )
      : null;

  const timedTranscript = req.windows
    .map((w) => {
      const thoughts = w.reactions
        .map((r) => `${r.personaId}(${r.delta >= 0 ? "+" : ""}${r.delta}, ${r.mood}): "${r.innerThought}"`)
        .join(" | ");
      return `[${formatClock(w.startSec)}-${formatClock(w.endSec)}] ${w.transcript || "(silence)"}\n  Room thoughts: ${thoughts}`;
    })
    .join("\n");

  const pauseList =
    req.pauses.length > 0
      ? req.pauses
          .map((p) => `${formatClock(p.startSec)} (${p.durationSec.toFixed(1)}s)`)
          .join(", ")
      : "none";

  const area5Rule = req.cameraOn
    ? `Include at least 1 note on physical body acting / eye contact and at least 1 note on vocal prosody / pauses.`
    : `Camera was OFF: do NOT penalize body language or eye contact. Grade "Stage Presence & Body Language" purely on vocal presence and composure.`;

  const curveballRule = req.curveball
    ? `Curveball thrown (${req.curveball.kind}): "${req.curveball.text}". Provide curveballFeedback.`
    : `No curveball was thrown: set curveballFeedback to null.`;

  const qnaRule = req.question
    ? `Q&A question from ${req.question.personaId}: "${req.question.question}". Speaker answer: "${req.answerTranscript || "(no answer recorded)"}". Provide qnaFeedback.`
    : `Q&A was skipped: set qnaFeedback to null and do NOT penalize skipping Q&A.`;

  const system = `You are a seasoned Toastmasters General Evaluator and public speaking coach delivering a warm, insightful, specific post-speech evaluation in classic Toastmasters CRC format (Commend · Recommend · Challenge). Do NOT just recite numbers—explain what the speaker actually said and did, why it worked or lost the room, and how to level up.

Strict grounding & Toastmasters structure rules:
1. Return \`headline\` (8-14 words summarizing the heart of the speech and main takeaway) and \`overallScore\` (integer 0-100).
2. Return 5 to 7 \`notes\` organized strictly into the 3 Toastmasters pillars:
   - 2 to 3 notes with \`kind: "worked"\` (**What You Did Right / Commend**): Celebrate specific moments from their transcript, vocal variety, or body language, explaining *why* it connected with the audience.
   - 2 to 3 notes with \`kind: "try"\` (**What Can Be Improved / Recommend**): Give constructive, encouraging advice on specific weak spots (filler crutches like um/like/you know/basically, rushing, flat tone, note-reading, vague claims) with a concrete \`howTo\` showing exactly how to phrase or deliver it next time.
   - 1 to 2 notes with \`kind: "close"\` (**Challenge Yourself Next Speech / Challenge**): Give a bold, concrete, motivating stretch challenge for their very next speech (e.g., a specific delivery technique, pause habit, or physical gesture goal).
   Every non-empty \`quote\` MUST be copied CHARACTER-FOR-CHARACTER (4-14 words) from the timed transcript below. Never invent or paraphrase quotes! Set \`timestampSec\` to the start second of that quote (or null for the overall next-speech challenge).
3. ${area5Rule}
4. Return \`grammarian\` with \`bestPhrase\` (verbatim quote + why) and 0-4 \`slips\` (verbatim quote + cleaner fix).
5. Return \`scorecard\` with EXACTLY 8 rows covering these exact area names: ${AREAS.join(", ")}.
6. Return \`audienceVerdicts\` with 3 spoken 1-2 sentence verdicts for "tan" (${info.tan.name}), "mei" (${info.mei.name}), and "rose" (${info.rose.name}), staying in character and referencing what the speaker actually said. You may include optional Gemini 3.8 TTS inline tags (<throat-clearing>, <laugh>, <sigh>, <short pause>).
7. ${curveballRule}
8. ${qnaRule}`;

  const user = `Topic: "${req.topic}"
Scenario: ${SCENARIO_NAMES[req.scenarioId] ?? req.scenarioId} | Preset: ${req.presetId}
Word/Phrase of the Day: "${req.wordOfDay || "(none)"}" (used ${wordOfDayCount} times)

MEASURED TELEMETRY (authoritative):
- Real duration: ${req.durationSec.toFixed(1)}s | Timer clock: ${req.timerSec.toFixed(1)}s | Speaking time: ${req.speakingSec.toFixed(1)}s
- Pace: ${Math.round(req.wpm)} WPM | Vocal dynamic range: ${req.vocalDynamicRangeDb.toFixed(1)} dB
- Fillers: ${totalFillers} total (${fillerSummary})
- Pauses >= 1.5s: ${pauseList}
- Camera: ${req.cameraOn ? `ON (eye contact ${eyeContactPct ?? 0}%, body acts: ${bodyActs.length > 0 ? bodyActs.join("; ") : "none"})` : "OFF"}

TIMED TRANSCRIPT & ROOM THOUGHTS:
${timedTranscript || "(empty transcript)"}

AUDIENCE SHEETS:
${sheetsFor(req.audienceProfile)}`;

  return { system, user };
}

export function flawedSpeechPrompt(): PromptPair {
  return {
    system:
      "You write a short, lively 90-second rehearsal speech (160-220 words) that intentionally contains exactly 4 clear, coachable public speaking flaws AND 2 genuine strengths, so a user can practice giving a Reverse Evaluation.",
    user: `Generate a realistic impromptu speech with:
- A catchy title
- A natural spoken script (160-220 words) that embeds 4 distinct flaws (e.g., filler cluster, unproved claim/stat, weak/abrupt closing, rambling tangent) and 2 genuine strengths (e.g., vivid opening image, relatable personal honesty)
- \`flaws\`: exactly 4 objects with id (e.g. "f1".."f4"), label, evidence (exact excerpt), and 2-4 lowercase keywords
- \`strengths\`: exactly 2 concise strengths`,
  };
}

export function gradePrompt(req: GradeRequest): PromptPair {
  const flawsList = req.speech.flaws
    .map(
      (f) =>
        `- ${f.id}: ${f.label} (evidence: "${f.evidence}", keywords: ${f.keywords.join(", ")})`
    )
    .join("\n");
  const strengthsList = req.speech.strengths.map((s, i) => `${i + 1}. ${s}`).join("\n");

  return {
    system: `You grade a user's verbal evaluation of a flawed practice speech.
Be fair and credit semantic matches (not just exact keywords). Check whether the user:
1. Caught each of the 4 embedded flaws (record flawId, caught boolean, and short whatUserSaid excerpt).
2. Opened with a genuine commendation (\`openedWithCommend\`).
3. Gave concrete "how-to" suggestions rather than vague criticism (\`gaveHowTos\`).
4. Closed with encouragement (\`closedWithEncouragement\`).
5. Noticed 0, 1, or 2 of the embedded strengths (\`strengthsNoticed\`).
Provide a crisp 1-2 sentence \`coachingSummary\`.`,
    user: `FLAWED SPEECH ("${req.speech.title}"):
${req.speech.script}

EMBEDDED FLAWS:
${flawsList}

EMBEDDED STRENGTHS:
${strengthsList}

USER'S EVALUATION TRANSCRIPT:
"${req.evaluatorTranscript || "(no evaluation transcript)"}"`,
  };
}

export function retakePrompt(req: RetakeRequest): PromptPair {
  return {
    system:
      "You are a concise speech coach helping a speaker rewrite one specific moment in their own natural voice.",
    user: `Topic: "${req.topic}"
Original quote: "${req.quote}"
Coach observation: "${req.point}"
How-to tip: "${req.howTo}"
Surrounding context: "${req.contextTranscript}"

Write a 40-70 word \`betterVersion\` applying the tip in the speaker's own voice, plus a crisp \`whatChanged\` summary (under 20 words).`,
  };
}

export function retakeComparePrompt(req: RetakeCompareRequest): PromptPair {
  return {
    system:
      "You compare a speaker's original clip against their targeted retake in one punchy, encouraging sentence under 25 words.",
    user: `ORIGINAL:
Transcript: "${req.original.transcript}"
Fillers: ${req.original.fillers} | WPM: ${Math.round(req.original.wpm)} | Longest pause: ${req.original.longestPauseSec.toFixed(1)}s

RETAKE:
Transcript: "${req.retake.transcript}"
Fillers: ${req.retake.fillers} | WPM: ${Math.round(req.retake.wpm)} | Longest pause: ${req.retake.longestPauseSec.toFixed(1)}s

Give a concrete verdict (< 25 words) highlighting what improved or what to tighten next.`,
  };
}

export function audiencePrompt(description: string): PromptPair {
  return {
    system: `${AUDIENCE_RULES}
Choose each persona's voice strictly matching their gender and age from these Gemini 3.8 TTS voices:
- Male voices: Orus (Firm executive), Algenib (Gravelly senior), Charon (Informative anchor), Sadaltager (Knowledgeable mentor), Rasalgethi (Analytical), Puck (Upbeat), Fenrir (Excitable), Schedar (Even), Sadachbia (Lively).
- Female voices: Gacrux (Mature mentor), Sulafat (Warm), Vindemiatrix (Gentle), Zephyr (Bright young), Laomedeia (Upbeat young), Leda (Youthful), Aoede (Breezy), Kore (Firm).
Allowed voice names: ${ALLOWED_VOICES.join(", ")}.`,
    user: `Build a 3-person audience for this speaking room: "${description}".`,
  };
}

export type TtsStyleContext =
  | "topic"
  | "curveball"
  | "tan"
  | "mei"
  | "rose"
  | "evaluation"
  | "flawedSpeech";

export interface TtsStyleSpec {
  voice: VoiceName;
  style: string;
  fast: boolean;
}

export function ttsStyle(
  context: TtsStyleContext,
  profile?: AudienceProfile
): TtsStyleSpec {
  const info = personaInfo(profile);
  switch (context) {
    case "topic":
      return {
        voice: EVALUATOR_VOICE,
        style: "warm, clear stage host introducing a speaker",
        fast: false,
      };
    case "curveball":
      return {
        voice: EVALUATOR_VOICE,
        style: "urgent, playful live game-show producer",
        fast: true,
      };
    case "tan":
      return {
        voice: info.tan.voice,
        style: "measured, sceptical senior executive, dry wit",
        fast: false,
      };
    case "mei":
      return {
        voice: info.mei.voice,
        style: "upbeat, candid young designer, expressive inflection",
        fast: false,
      };
    case "rose":
      return {
        voice: info.rose.voice,
        style: "warm, encouraging mentor, gentle smile in voice",
        fast: false,
      };
    case "evaluation":
      return {
        voice: EVALUATOR_VOICE,
        style: "supportive, articulate public speaking coach",
        fast: false,
      };
    case "flawedSpeech":
      return {
        voice: SPEAKER_VOICE,
        style: "slightly nervous club speaker, uneven pacing",
        fast: false,
      };
  }
}

export function liveStageInstruction(
  topic: string,
  profile?: AudienceProfile
): string {
  const info = personaInfo(profile);
  const personaNames = PERSONA_IDS.map((id) => info[id].name).join(", ");
  return `You are the live front row (${personaNames}) watching a speaker rehearse on "${topic}".
While the speaker is delivering their main speech:
1. DO NOT speak full sentences over them. Stay quiet unless a joke or dramatic physical act genuinely earns a brief 0.5-second natural chuckle or soft "Mm!".
2. Continuously watch the incoming webcam frames and listen to their tone. Whenever the speaker acts with their body (opens arms wide, counts on fingers, leans into the lens, mimes an action, or looks down at notes/phone) or shifts vocal energy, call \`emit_stage_reaction\` immediately with updated moods, deltas, and 3-5 word stage bubbles.`;
}

export function liveHotseatInstruction(params: {
  personaId: PersonaId;
  topic: string;
  transcript: string;
  openingQuestion: string;
  audienceProfile?: AudienceProfile;
}): string {
  const info = personaInfo(params.audienceProfile);
  const p = info[params.personaId];
  return `You are ${p.name} (${p.sheet}).
The speaker just finished a speech on "${params.topic}". Summary of what they said: "${params.transcript}".
Open immediately by asking this question in character: "${params.openingQuestion}".
Listen to their live spoken answer AND watch their webcam body language (do they hold eye contact and gesture confidently, or shrug and read notes?).
If they dodge the question or stay vague, push back once with a sharp, respectful 1-sentence follow-up referencing either their words or their hesitation.
Once they give a solid answer (or after one follow-up), give a crisp 1-sentence in-character closing nod so the session can wrap up cleanly. Keep every turn under 18 seconds.`;
}
