import {
  AREAS,
  PERSONA_IDS,
  type AttentionSnapshot,
  type EvaluateRequest,
  type Evaluation,
  type EvaluationModel,
  type FillerMoment,
  type FlawedSpeech,
  type GradeModel,
  type GradeResult,
  type HighlightMoment,
  type PersonaId,
  type PersonaReaction,
  type WindowModel,
  type WindowRequest,
  type WindowResult,
} from "../../shared/schemas.js";
import {
  countSoundFillers,
  countWordUses,
  coverage,
  findBestWindowMatch,
  trimStageBubble,
} from "./ground.js";

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function fallbackWindow(
  startSec: number,
  endSec: number,
  error?: string
): WindowResult {
  const reactions: PersonaReaction[] = PERSONA_IDS.map((personaId) => ({
    personaId,
    delta: 0,
    mood: "neutral",
    stageBubble: "",
    innerThought: "Listening closely to where the speaker takes this point.",
  }));

  return {
    startSec,
    endSec,
    transcript: "",
    fillers: [],
    wordOfDayUses: 0,
    bodyAct: "none",
    bodyNote: "",
    eyeContact: false,
    jokeLanded: false,
    reactions,
    fallback: true,
    ...(error ? { error } : {}),
  };
}

/**
 * Lesson 8 & 9: Normalize window output, clamp timestamps to [startSec, endSec],
 * reconcile deterministic sound fillers + word-of-day counts, trim stage bubbles to 5 words,
 * and suppress jokeLanded on silent clips.
 */
export function postWindow(
  model: WindowModel,
  req: Pick<
    WindowRequest,
    "startSec" | "endSec" | "wordOfDay" | "frameStripBase64"
  >
): WindowResult {
  const startSec = Math.max(0, req.startSec);
  const endSec = Math.max(startSec, req.endSec);
  const clipDuration = Math.max(0, endSec - startSec);
  const transcript = model.transcript.trim();
  const isSilent = transcript.length === 0;

  // 1. Convert model fillers to absolute timestamps clamped to [startSec, endSec]
  const modelFillers: FillerMoment[] = model.fillers
    .filter((f) => f.word.trim().length > 0)
    .map((f) => {
      const clampedOffset = clamp(f.offsetSec, 0, clipDuration);
      return {
        word: f.word.trim().toLowerCase(),
        timeSec: round2(clamp(startSec + clampedOffset, startSec, endSec)),
      };
    });

  // 2. Deterministic sound filler reconciliation (union of model & regex counts)
  const regexFillers = isSilent ? [] : countSoundFillers(transcript);
  const reconciled: FillerMoment[] = [...modelFillers];

  if (regexFillers.length > 0) {
    const modelCounts = new Map<string, number>();
    for (const f of modelFillers) {
      modelCounts.set(f.word, (modelCounts.get(f.word) ?? 0) + 1);
    }

    const regexCounts = new Map<string, number>();
    for (const w of regexFillers) {
      regexCounts.set(w, (regexCounts.get(w) ?? 0) + 1);
    }

    const missing: string[] = [];
    for (const [word, rCount] of regexCounts.entries()) {
      const mCount = modelCounts.get(word) ?? 0;
      for (let i = 0; i < rCount - mCount; i += 1) {
        missing.push(word);
      }
    }

    for (let i = 0; i < missing.length; i += 1) {
      const frac = (i + 1) / (missing.length + 1);
      reconciled.push({
        word: missing[i],
        timeSec: round2(startSec + clipDuration * frac),
      });
    }
  }

  reconciled.sort((a, b) => a.timeSec - b.timeSec);

  // 3. Word of day uses
  const wordOfDayUses = isSilent ? 0 : countWordUses(transcript, req.wordOfDay);

  // 4. Camera-off guard
  const hasImage = Boolean(req.frameStripBase64 && req.frameStripBase64.length > 0);
  const bodyAct = hasImage ? model.bodyAct : "none";
  const bodyNote = hasImage ? model.bodyNote.trim() : "";
  const eyeContact = hasImage ? Boolean(model.eyeContact) : false;

  // 5. Canonicalize 3 persona reactions and trim stageBubble to max 5 words
  const byId = new Map<PersonaId, PersonaReaction>();
  for (const r of model.reactions) {
    byId.set(r.personaId, {
      personaId: r.personaId,
      delta: Math.round(clamp(r.delta, -18, 18)),
      mood: r.mood,
      stageBubble: trimStageBubble(r.stageBubble, 5),
      innerThought: r.innerThought.trim(),
    });
  }

  const reactions: PersonaReaction[] = PERSONA_IDS.map(
    (id) =>
      byId.get(id) ?? {
        personaId: id,
        delta: 0,
        mood: "neutral",
        stageBubble: "",
        innerThought: "Following the speaker's thread closely.",
      }
  );

  return {
    startSec,
    endSec,
    transcript,
    fillers: reconciled,
    wordOfDayUses,
    bodyAct,
    bodyNote,
    eyeContact,
    jokeLanded: isSilent ? false : Boolean(model.jokeLanded),
    reactions,
  };
}

function avgAttention(snap: AttentionSnapshot): number {
  return (snap.tan + snap.mei + snap.rose) / 3;
}

export function computeHighlights(
  history: ReadonlyArray<AttentionSnapshot>,
  windows: EvaluateRequest["windows"]
): { peakMoment: HighlightMoment | null; cliffMoment: HighlightMoment | null } {
  let peakMoment: HighlightMoment | null = null;
  let cliffMoment: HighlightMoment | null = null;

  if (history.length >= 2) {
    let bestGain = 0;
    let worstDrop = 0;

    for (let i = 1; i < history.length; i += 1) {
      const delta = round2(avgAttention(history[i]) - avgAttention(history[i - 1]));
      if (delta > bestGain) {
        bestGain = delta;
        peakMoment = {
          timeSec: round2(history[i].timeSec),
          delta: Math.round(delta),
          label: "Room attention surged",
        };
      }
      if (delta < worstDrop) {
        worstDrop = delta;
        cliffMoment = {
          timeSec: round2(history[i].timeSec),
          delta: Math.round(delta),
          label: "Room attention dipped",
        };
      }
    }
  }

  // Fallback to per-window summed reaction deltas if history had no movement
  if (!peakMoment || !cliffMoment) {
    let bestWindowDelta = 0;
    let worstWindowDelta = 0;

    for (const w of windows) {
      const avgDelta =
        w.reactions.length > 0
          ? w.reactions.reduce((acc, r) => acc + r.delta, 0) / w.reactions.length
          : 0;

      if (!peakMoment && avgDelta > bestWindowDelta) {
        bestWindowDelta = avgDelta;
        peakMoment = {
          timeSec: round2(w.startSec),
          delta: Math.round(avgDelta),
          label: w.jokeLanded
            ? "Joke landed with the room"
            : w.bodyAct !== "none"
              ? `Strong moment (${w.bodyAct.replace(/_/g, " ")})`
              : "Strong audience lift",
        };
      }

      if (!cliffMoment && avgDelta < worstWindowDelta) {
        worstWindowDelta = avgDelta;
        cliffMoment = {
          timeSec: round2(w.startSec),
          delta: Math.round(avgDelta),
          label: "Attention dropped here",
        };
      }
    }
  }

  return { peakMoment, cliffMoment };
}

/**
 * Lesson 10, 11, 18: Ground every note quote against the real timed transcript
 * (coverage >= 0.7), re-anchor timestamps, track droppedClaims, enforce skipped-step rules,
 * and compute deterministic Peak/Cliff highlights.
 */
export function postEvaluation(
  model: EvaluationModel,
  req: EvaluateRequest,
  calibratedByDecisionApi = false
): Evaluation {
  let droppedClaims = 0;
  const fullTranscript = req.windows
    .map((w) => w.transcript)
    .filter(Boolean)
    .join(" ");

  const groundedNotes = model.notes.map((note) => {
    const rawQuote = note.quote.trim();
    if (!rawQuote) {
      const clampedTs =
        note.timestampSec !== null
          ? round2(clamp(note.timestampSec, 0, Math.max(0, req.durationSec)))
          : null;
      return { ...note, quote: "", timestampSec: clampedTs };
    }

    const match = findBestWindowMatch(rawQuote, req.windows);
    if (match.coverage >= 0.7) {
      return {
        ...note,
        quote: rawQuote,
        timestampSec: match.timestampSec ?? note.timestampSec,
      };
    }

    // Hallucinated quote: strip and record dropped claim
    droppedClaims += 1;
    return {
      ...note,
      quote: "",
      timestampSec: null,
    };
  });

  // Ground grammarian bestPhrase and slips
  let bestPhrase = { ...model.grammarian.bestPhrase };
  if (bestPhrase.quote.trim() && coverage(bestPhrase.quote, fullTranscript) < 0.7) {
    droppedClaims += 1;
    bestPhrase = { quote: "", why: bestPhrase.why };
  }

  const groundedSlips = model.grammarian.slips.filter((slip) => {
    if (!slip.quote.trim()) return false;
    if (coverage(slip.quote, fullTranscript) >= 0.7) return true;
    droppedClaims += 1;
    return false;
  });

  // Ensure all 8 scorecard areas exist in canonical order
  const rowByArea = new Map(model.scorecard.map((r) => [r.area, r]));
  const scorecard = AREAS.map((area) => {
    const existing = rowByArea.get(area);
    if (existing) {
      return {
        area,
        score: Math.round(clamp(existing.score, 1, 5)),
        note: existing.note.trim(),
      };
    }
    return {
      area,
      score: 3,
      note: "Solid baseline with room to sharpen further.",
    };
  });

  // Ensure all 3 personas have verdicts
  const verdictById = new Map(
    model.audienceVerdicts.map((v) => [v.personaId, v])
  );
  const audienceVerdicts = PERSONA_IDS.map((personaId) => {
    const existing = verdictById.get(personaId);
    return (
      existing ?? {
        personaId,
        verdict: "Good effort up there—keep building on your strongest moment.",
      }
    );
  });

  const { peakMoment, cliffMoment } = computeHighlights(
    req.history,
    req.windows
  );

  return {
    headline: model.headline.trim(),
    overallScore: Math.round(clamp(model.overallScore, 0, 100)),
    notes: groundedNotes,
    grammarian: {
      bestPhrase,
      slips: groundedSlips,
    },
    scorecard,
    audienceVerdicts,
    curveballFeedback: req.curveball ? model.curveballFeedback : null,
    qnaFeedback: req.question ? model.qnaFeedback : null,
    droppedClaims,
    calibratedByDecisionApi,
    peakMoment,
    cliffMoment,
  };
}

/**
 * Lesson 11: Deterministic Reverse Evaluation score math.
 * - 4 flaws * 15 pts = 60 pts
 * - openedWithCommend = 10 pts
 * - gaveHowTos = 15 pts
 * - closedWithEncouragement = 5 pts
 * - strengthsNoticed (0..2) * 5 pts = 10 pts
 * Total: 0..100
 */
export function postGrade(model: GradeModel, speech: FlawedSpeech): GradeResult {
  const validFlawIds = new Set(speech.flaws.map((f) => f.id));

  const matchById = new Map(
    model.flawMatches
      .filter((m) => validFlawIds.has(m.flawId))
      .map((m) => [m.flawId, m])
  );

  const caughtSet = new Set<string>();
  for (const id of model.caughtFlawIds) {
    if (validFlawIds.has(id)) caughtSet.add(id);
  }
  for (const m of matchById.values()) {
    if (m.caught) caughtSet.add(m.flawId);
  }

  const normalizedMatches = speech.flaws.map((flaw) => {
    const existing = matchById.get(flaw.id);
    const caught = caughtSet.has(flaw.id);
    return {
      flawId: flaw.id,
      caught,
      whatUserSaid: existing?.whatUserSaid ?? "",
    };
  });

  const caughtFlawIds = normalizedMatches
    .filter((m) => m.caught)
    .map((m) => m.flawId);

  const strengthsNoticed = Math.round(clamp(model.strengthsNoticed, 0, 2));

  const rawScore =
    caughtFlawIds.length * 15 +
    (model.openedWithCommend ? 10 : 0) +
    (model.gaveHowTos ? 15 : 0) +
    (model.closedWithEncouragement ? 5 : 0) +
    strengthsNoticed * 5;

  return {
    caughtFlawIds,
    flawMatches: normalizedMatches,
    openedWithCommend: Boolean(model.openedWithCommend),
    gaveHowTos: Boolean(model.gaveHowTos),
    closedWithEncouragement: Boolean(model.closedWithEncouragement),
    strengthsNoticed,
    coachingSummary: model.coachingSummary.trim(),
    score: clamp(rawScore, 0, 100),
  };
}
