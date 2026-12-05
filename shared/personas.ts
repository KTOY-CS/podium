import {
  ALLOWED_VOICES,
  BODY_ACTS,
  MOODS,
  PERSONA_IDS,
  type BodyAct,
  type Mood,
  type PersonaId,
  type VoiceName,
} from "./schemas.js";

export {
  ALLOWED_VOICES,
  BODY_ACTS,
  MOODS,
  PERSONA_IDS,
  type BodyAct,
  type Mood,
  type PersonaId,
  type VoiceName,
};

export const EVALUATOR_VOICE: VoiceName = "Kore";
export const SPEAKER_VOICE: VoiceName = "Puck";

export interface PersonaColors {
  top: string;
  accent: string;
  hair: string;
}

export interface PersonaSpec {
  id: PersonaId;
  name: string;
  role: string;
  wants: string;
  loses: string;
  voice: VoiceName;
  fallbackPitch: number;
  fallbackRate: number;
  colors: PersonaColors;
  lineColor: string;
  ttsStyle: string;
  sheet: string;
}

export const PERSONAS: Record<PersonaId, PersonaSpec> = {
  tan: {
    id: "tan",
    name: "Mr Tan",
    role: "Senior Evaluator & Pragmatist",
    wants:
      "Concrete evidence, 1-2-3 structure, deliberate pauses, eye contact.",
    loses:
      "Vague claims, um/uh filler storms, >185 WPM, reading off notes.",
    voice: "Charon",
    fallbackPitch: 0.88,
    fallbackRate: 0.96,
    colors: {
      top: "#2E3B6E",
      accent: "#E8B94F",
      hair: "#3B3F54",
    },
    lineColor: "#8DB4FF",
    ttsStyle: "measured, sceptical senior executive, dry wit",
    sheet:
      'Mr Tan (id "tan"), 58, retired engineering director and veteran club evaluator. Judges SUBSTANCE & STRUCTURE. Wants proof, crisp transitions, and confident eye contact. Attention rises for: specific numbers or stories, counting points on fingers, deliberate pauses after key lines. Attention drops for: vague platitudes, repeated "um/uh" fillers, looking down at notes, rambling. Moods used most: sceptical, neutral, engaged, impressed, confused. Voice of thoughts: dry, sharp, concise. Stage bubble examples: "Prove that claim.", "Clean 1-2-3!", "Eyes up here."',
  },
  mei: {
    id: "mei",
    name: "Mei",
    role: "Restless Creative & Vibe Check",
    wants:
      "Vivid stories, physical energy, hand gestures, humor, dynamic pace.",
    loses:
      "Monotone delivery, frozen posture, >5s silences, corporate jargon.",
    voice: "Leda",
    fallbackPitch: 1.12,
    fallbackRate: 1.06,
    colors: {
      top: "#236B6E",
      accent: "#5FD6B4",
      hair: "#1F2233",
    },
    lineColor: "#5FD6B4",
    ttsStyle: "upbeat, candid young designer, expressive inflection",
    sheet:
      'Mei (id "mei"), 24, product designer with zero patience for boring slides. Judges ENERGY, STORY & PHYSICAL PRESENCE. Wants vivid imagery, expressive body acting, vocal variety, and wit. Attention rises for: acting out a moment with hands/posture, leaning in for a secret, punchy jokes, brisk storytelling. Attention drops for: robotic monotone, frozen posture, 5-second dead air, buzzwords. Moods used most: bored, distracted, amused, engaged, impressed. Voice of thoughts: candid, Gen-Z brisk, playful. Stage bubble examples: "Okay I\'m hooked!", "Is that the end?", "Love that gesture!"',
  },
  rose: {
    id: "rose",
    name: "Auntie Rose",
    role: "Warm Mentor & Heart Listener",
    wants:
      "Emotional honesty, open posture, warm expression, clear takeaway.",
    loses:
      "Crossed arms, hiding off-frame, cynicism, giving up on a stumble.",
    voice: "Sulafat",
    fallbackPitch: 1.03,
    fallbackRate: 0.95,
    colors: {
      top: "#8C3B63",
      accent: "#FF94B7",
      hair: "#5A465C",
    },
    lineColor: "#FF94B7",
    ttsStyle: "warm, encouraging mentor, gentle smile in voice",
    sheet:
      'Auntie Rose (id "rose"), 64, community organiser who cheers every brave speaker on. Judges WARMTH, AUTHENTICITY & CONNECTION. Wants heart, open arms, and a human lesson. Attention rises for: personal vulnerability, open welcoming gestures, smiling through a recovery, weaving in the key phrase naturally. Attention drops for: crossed arms, hiding off camera, cold detached listing. Moods used most: engaged, amused, impressed, neutral. Voice of thoughts: warm, encouraging, observant. Stage bubble examples: "Felt that!", "Open up—breathe.", "Beautiful recovery!"',
  },
};
