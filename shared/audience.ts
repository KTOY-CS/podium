import {
  PERSONA_IDS,
  type BodyAct,
  type Mood,
  type PersonaId,
  type PersonaReaction,
} from "./schemas.js";

export type Pose =
  | "idle"
  | "lean"
  | "laugh"
  | "frown"
  | "puzzled"
  | "slump"
  | "phone"
  | "clap"
  | "hand"
  | "nod";

export interface StageBubble {
  text: string;
  shownAtMs: number;
  expiresAtMs: number;
  badge?: Mood | BodyAct;
  source: "model" | "local";
}

export interface InnerThoughtEntry {
  timeSec: number;
  personaId: PersonaId;
  thought: string;
  mood: Mood;
  delta: number;
}

export interface ListenerState {
  id: PersonaId;
  attention: number;
  mood: Mood;
  moodChangedAtMs: number;
  bubble: StageBubble | null;
  lastLocalBubbleAtMs: number;
  forcedPose: Pose | null;
  forcedPoseUntilMs: number;
}

export interface AudienceState {
  listeners: Record<PersonaId, ListenerState>;
  thoughts: InnerThoughtEntry[];
  lastReactionAtMs: number;
}

export interface ApplyReactionsOptions {
  nowMs: number;
  timeSec?: number;
  jokeLanded?: boolean;
  bodyAct?: BodyAct;
}

export interface TickSignals {
  nowMs: number;
  elapsedSec: number;
  wpm: number;
  currentPauseSec: number;
  recentPauseSec?: number;
  recentPeakDb?: number;
  speakingDb?: number;
  fillersInLast10s: number;
  cameraOn: boolean;
  motionEnergy: number;
  frozenSec: number;
  leanIn: boolean;
  dtSec?: number;
}

export const MOOD_DWELL_MS = 3000;
export const BUBBLE_STAGGER_MS = 1400;
export const BUBBLE_LIFETIME_MS = 4500;
export const LOCAL_BUBBLE_COOLDOWN_MS = 12000;
export const MAX_VISIBLE_BUBBLES = 2;
export const MAX_STAGE_BUBBLE_WORDS = 5;

const INITIAL_ATTENTION: Record<PersonaId, number> = {
  tan: 50,
  mei: 55,
  rose: 65,
};

function clampAttention(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

function cloneListener(l: ListenerState): ListenerState {
  return {
    ...l,
    bubble: l.bubble ? { ...l.bubble } : null,
  };
}

function cloneListeners(
  listeners: Record<PersonaId, ListenerState>
): Record<PersonaId, ListenerState> {
  return {
    tan: cloneListener(listeners.tan),
    mei: cloneListener(listeners.mei),
    rose: cloneListener(listeners.rose),
  };
}

export function trimStageBubble(
  text: string,
  maxWords: number = MAX_STAGE_BUBBLE_WORDS
): string {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  const words = cleaned.split(" ");
  if (words.length <= maxWords) return cleaned;
  return words.slice(0, maxWords).join(" ");
}

export function initialAudience(nowMs = 0): AudienceState {
  const make = (id: PersonaId): ListenerState => ({
    id,
    attention: INITIAL_ATTENTION[id],
    mood: "neutral",
    moodChangedAtMs: nowMs,
    bubble: null,
    lastLocalBubbleAtMs: -Infinity,
    forcedPose: null,
    forcedPoseUntilMs: 0,
  });

  return {
    listeners: {
      tan: make("tan"),
      mei: make("mei"),
      rose: make("rose"),
    },
    thoughts: [],
    lastReactionAtMs: nowMs,
  };
}

function activeBubbleCount(
  listeners: Record<PersonaId, ListenerState>,
  nowMs: number,
  excludeId?: PersonaId
): number {
  let count = 0;
  for (const id of PERSONA_IDS) {
    if (id === excludeId) continue;
    const b = listeners[id].bubble;
    if (b && nowMs < b.expiresAtMs) count++;
  }
  return count;
}

export function applyReactions(
  state: AudienceState,
  reactions: readonly PersonaReaction[],
  opts: ApplyReactionsOptions
): AudienceState {
  const { nowMs, timeSec = nowMs / 1000, jokeLanded = false, bodyAct } = opts;
  const listeners = cloneListeners(state.listeners);
  const newThoughts: InnerThoughtEntry[] = [...state.thoughts];

  // Pick up to MAX_VISIBLE_BUBBLES non-empty stage bubbles prioritized by |delta|
  const bubbleCandidates = reactions
    .map((r) => ({
      personaId: r.personaId,
      delta: r.delta,
      mood: r.mood,
      text: trimStageBubble(r.stageBubble),
    }))
    .filter((item) => item.text.length > 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, MAX_VISIBLE_BUBBLES);

  const bubbleOrder = new Map<PersonaId, number>();
  bubbleCandidates.forEach((c, idx) => bubbleOrder.set(c.personaId, idx));

  // If we're scheduling new bubbles, clear older expired ones and enforce max 2 total
  for (const id of PERSONA_IDS) {
    const b = listeners[id].bubble;
    if (b && nowMs >= b.expiresAtMs) {
      listeners[id].bubble = null;
    }
  }
  if (bubbleCandidates.length > 0) {
    for (const id of PERSONA_IDS) {
      if (!bubbleOrder.has(id) && bubbleCandidates.length >= MAX_VISIBLE_BUBBLES) {
        listeners[id].bubble = null;
      }
    }
  }

  const dramaticOverride = bodyAct === "dramatic_act_out";

  for (const reaction of reactions) {
    const id = reaction.personaId;
    const listener = listeners[id];
    if (!listener) continue;

    const jokeBonus = jokeLanded ? 4 : 0;
    listener.attention = clampAttention(
      listener.attention + reaction.delta + jokeBonus
    );

    const nextMood: Mood = jokeLanded ? "amused" : reaction.mood;
    const canSwitchMood =
      nowMs - listener.moodChangedAtMs >= MOOD_DWELL_MS ||
      Math.abs(reaction.delta) >= 12 ||
      jokeLanded ||
      dramaticOverride;

    if (canSwitchMood && nextMood !== listener.mood) {
      listener.mood = nextMood;
      listener.moodChangedAtMs = nowMs;
    }

    if (jokeLanded) {
      listener.forcedPose = "laugh";
      listener.forcedPoseUntilMs = Math.max(
        listener.forcedPoseUntilMs,
        nowMs + 3000
      );
    }

    const order = bubbleOrder.get(id);
    if (order !== undefined) {
      const text = trimStageBubble(reaction.stageBubble);
      const shownAtMs = nowMs + order * BUBBLE_STAGGER_MS;
      listener.bubble = {
        text,
        shownAtMs,
        expiresAtMs: shownAtMs + BUBBLE_LIFETIME_MS,
        badge:
          bodyAct && bodyAct !== "none" ? bodyAct : listener.mood,
        source: "model",
      };
    }

    const thought = reaction.innerThought.trim();
    if (thought.length > 0) {
      newThoughts.push({
        timeSec,
        personaId: id,
        thought,
        mood: listener.mood,
        delta: reaction.delta,
      });
    }
  }

  return {
    listeners,
    thoughts: newThoughts,
    lastReactionAtMs: nowMs,
  };
}

function trySetLocalBubble(
  listeners: Record<PersonaId, ListenerState>,
  id: PersonaId,
  text: string,
  nowMs: number,
  badge?: Mood | BodyAct
): void {
  const listener = listeners[id];
  if (nowMs - listener.lastLocalBubbleAtMs < LOCAL_BUBBLE_COOLDOWN_MS) return;
  if (activeBubbleCount(listeners, nowMs, id) >= MAX_VISIBLE_BUBBLES) return;

  listener.bubble = {
    text: trimStageBubble(text),
    shownAtMs: nowMs,
    expiresAtMs: nowMs + BUBBLE_LIFETIME_MS,
    badge: badge ?? listener.mood,
    source: "local",
  };
  listener.lastLocalBubbleAtMs = nowMs;
}

function setMoodWithDwell(
  listener: ListenerState,
  mood: Mood,
  nowMs: number,
  force = false
): void {
  if (listener.mood === mood) return;
  if (force || nowMs - listener.moodChangedAtMs >= MOOD_DWELL_MS) {
    listener.mood = mood;
    listener.moodChangedAtMs = nowMs;
  }
}

export function tick(state: AudienceState, signals: TickSignals): AudienceState {
  const {
    nowMs,
    elapsedSec,
    wpm,
    currentPauseSec,
    recentPauseSec,
    recentPeakDb,
    speakingDb,
    fillersInLast10s,
    cameraOn,
    motionEnergy,
    frozenSec,
    leanIn,
    dtSec = 0.25,
  } = signals;

  const listeners = cloneListeners(state.listeners);

  // Clear expired bubbles and expired forced poses
  for (const id of PERSONA_IDS) {
    const l = listeners[id];
    if (l.bubble && nowMs >= l.bubble.expiresAtMs) {
      l.bubble = null;
    }
    if (l.forcedPose && nowMs >= l.forcedPoseUntilMs) {
      l.forcedPose = null;
      l.forcedPoseUntilMs = 0;
    }
  }

  // --- Positive Micro-Cues ---

  // 1. Power Beat: vocal emphasis followed by clean 1.8-3.0s deliberate pause
  const hasEmphasis = recentPeakDb === undefined || recentPeakDb >= -28;
  if (
    recentPauseSec !== undefined &&
    recentPauseSec >= 1.8 &&
    recentPauseSec <= 3.0 &&
    hasEmphasis
  ) {
    const tan = listeners.tan;
    setMoodWithDwell(tan, "engaged", nowMs, true);
    tan.forcedPose = "nod";
    tan.forcedPoseUntilMs = Math.max(tan.forcedPoseUntilMs, nowMs + 2500);
    tan.attention = clampAttention(tan.attention + 2);
  }

  // 2. Expressive Gesture + Good Pace (120-170 WPM & motionEnergy 0.05-0.22)
  if (
    cameraOn &&
    wpm >= 120 &&
    wpm <= 170 &&
    motionEnergy >= 0.05 &&
    motionEnergy <= 0.22
  ) {
    const rose = listeners.rose;
    rose.attention = clampAttention(rose.attention + Math.max(0.5, 2 * dtSec));
    if (rose.mood === "neutral" || rose.mood === "bored") {
      setMoodWithDwell(rose, "engaged", nowMs);
    }
  }

  // 3. Stage Whisper Lean-In (low speaking dB + camera leanIn)
  if (
    cameraOn &&
    leanIn &&
    speakingDb !== undefined &&
    speakingDb > -55 &&
    speakingDb <= -30
  ) {
    for (const id of PERSONA_IDS) {
      const l = listeners[id];
      l.forcedPose = "lean";
      l.forcedPoseUntilMs = Math.max(l.forcedPoseUntilMs, nowMs + 2500);
      l.attention = clampAttention(l.attention + Math.max(0.5, 1.5 * dtSec));
      if (l.mood === "neutral" || l.mood === "bored") {
        setMoodWithDwell(l, "engaged", nowMs);
      }
    }
  }

  // --- Negative Local Rules ---

  // 1. Silence > 6s puts Mei on her phone & drains Mei and Tan
  if (currentPauseSec > 6) {
    const drain = Math.max(0.5, 3 * dtSec);
    listeners.mei.attention = clampAttention(listeners.mei.attention - drain);
    listeners.tan.attention = clampAttention(listeners.tan.attention - drain);
    setMoodWithDwell(listeners.mei, "distracted", nowMs, true);
    listeners.mei.forcedPose = "phone";
    listeners.mei.forcedPoseUntilMs = Math.max(
      listeners.mei.forcedPoseUntilMs,
      nowMs + 3000
    );
    trySetLocalBubble(listeners, "mei", "Is that the end?", nowMs, "distracted");
  } else if (currentPauseSec > 4) {
    // Pause > 4s drains Mei & Tan
    const drain = Math.max(0.5, 2 * dtSec);
    listeners.mei.attention = clampAttention(listeners.mei.attention - drain);
    listeners.tan.attention = clampAttention(listeners.tan.attention - drain);
  }

  // 2. Speaking pace rules after 20s
  if (elapsedSec >= 20 && wpm > 185) {
    setMoodWithDwell(listeners.tan, "confused", nowMs);
    listeners.tan.attention = clampAttention(
      listeners.tan.attention - Math.max(0.3, 1.5 * dtSec)
    );
    trySetLocalBubble(
      listeners,
      "tan",
      "Slow down—losing you.",
      nowMs,
      "confused"
    );
  } else if (elapsedSec >= 20 && wpm > 0 && wpm < 95) {
    setMoodWithDwell(listeners.mei, "bored", nowMs);
    listeners.mei.attention = clampAttention(
      listeners.mei.attention - Math.max(0.3, 1.5 * dtSec)
    );
    trySetLocalBubble(
      listeners,
      "mei",
      "Pick up the pace?",
      nowMs,
      "bored"
    );
  }

  // 3. Filler cluster (>= 3 in 10s) makes Tan sceptical
  if (fillersInLast10s >= 3) {
    setMoodWithDwell(listeners.tan, "sceptical", nowMs);
    listeners.tan.attention = clampAttention(
      listeners.tan.attention - Math.max(0.4, 2 * dtSec)
    );
    trySetLocalBubble(listeners, "tan", "Um. Again.", nowMs, "sceptical");
  }

  // 4. Frozen statue (> 15s) with camera on makes Mei bored
  if (cameraOn && frozenSec > 15) {
    setMoodWithDwell(listeners.mei, "bored", nowMs);
    listeners.mei.attention = clampAttention(
      listeners.mei.attention - Math.max(0.3, 1.2 * dtSec)
    );
    trySetLocalBubble(listeners, "mei", "Move a little!", nowMs, "bored");
  }

  return {
    listeners,
    thoughts: state.thoughts,
    lastReactionAtMs: state.lastReactionAtMs,
  };
}

export function applause(
  state: AudienceState,
  nowMs: number,
  durationMs = 4000
): AudienceState {
  const listeners = cloneListeners(state.listeners);
  for (const id of PERSONA_IDS) {
    const l = listeners[id];
    l.forcedPose = "clap";
    l.forcedPoseUntilMs = nowMs + durationMs;
    l.mood = l.attention >= 60 ? "impressed" : "engaged";
    l.moodChangedAtMs = nowMs;
  }
  return {
    listeners,
    thoughts: state.thoughts,
    lastReactionAtMs: state.lastReactionAtMs,
  };
}

export function raiseHand(
  state: AudienceState,
  personaId: PersonaId,
  nowMs: number,
  durationMs = 15000
): AudienceState {
  const listeners = cloneListeners(state.listeners);
  for (const id of PERSONA_IDS) {
    if (id === personaId) {
      listeners[id].forcedPose = "hand";
      listeners[id].forcedPoseUntilMs = nowMs + durationMs;
    } else if (listeners[id].forcedPose === "hand") {
      listeners[id].forcedPose = null;
      listeners[id].forcedPoseUntilMs = 0;
    }
  }
  return {
    listeners,
    thoughts: state.thoughts,
    lastReactionAtMs: state.lastReactionAtMs,
  };
}

export function poseOf(listener: ListenerState, nowMs = 0): Pose {
  if (listener.forcedPose && nowMs < listener.forcedPoseUntilMs) {
    return listener.forcedPose;
  }
  if (listener.id === "mei" && listener.attention < 30) {
    return "phone";
  }
  switch (listener.mood) {
    case "amused":
      return "laugh";
    case "impressed":
      return "lean";
    case "engaged":
      return listener.attention >= 70 ? "lean" : "nod";
    case "confused":
      return "puzzled";
    case "sceptical":
      return "frown";
    case "bored":
      return "slump";
    case "distracted":
      return listener.id === "mei" ? "phone" : "slump";
    case "neutral":
    default:
      return "idle";
  }
}

export function visibleBubble(
  listener: ListenerState,
  nowMs: number
): StageBubble | null {
  const b = listener.bubble;
  if (!b) return null;
  if (nowMs < b.shownAtMs || nowMs >= b.expiresAtMs) return null;
  return b;
}

export function roomEnergy(state: AudienceState): number {
  const sum =
    state.listeners.tan.attention +
    state.listeners.mei.attention +
    state.listeners.rose.attention;
  return Math.round(sum / 3);
}
