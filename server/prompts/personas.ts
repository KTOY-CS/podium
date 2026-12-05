import {
  PERSONA_IDS,
  type AudienceProfile,
  type PersonaId,
  type ScenarioId,
  type VoiceName,
} from "../../shared/schemas.js";

export const EVALUATOR_VOICE: VoiceName = "Kore";
export const SPEAKER_VOICE: VoiceName = "Puck";

export const PERSONA_SHEETS: Record<PersonaId, string> = {
  tan: `Mr Tan (id "tan"), 58, retired engineering director and veteran club evaluator. Judges SUBSTANCE & STRUCTURE. Wants proof, crisp transitions, and confident eye contact. Attention rises for: specific numbers or stories, counting points on fingers, deliberate pauses after key lines. Attention drops for: vague platitudes, repeated "um/uh" fillers, looking down at notes, rambling. Moods used most: sceptical, neutral, engaged, impressed, confused. Voice of thoughts: dry, sharp, concise. Stage bubble examples: "Prove that claim.", "Clean 1-2-3!", "Eyes up here."`,
  mei: `Mei (id "mei"), 24, product designer with zero patience for boring slides. Judges ENERGY, STORY & PHYSICAL PRESENCE. Wants vivid imagery, expressive body acting, vocal variety, and wit. Attention rises for: acting out a moment with hands/posture, leaning in for a secret, punchy jokes, brisk storytelling. Attention drops for: robotic monotone, frozen posture, 5-second dead air, buzzwords. Moods used most: bored, distracted, amused, engaged, impressed. Voice of thoughts: candid, Gen-Z brisk, playful. Stage bubble examples: "Okay I'm hooked!", "Is that the end?", "Love that gesture!"`,
  rose: `Auntie Rose (id "rose"), 64, community organiser who cheers every brave speaker on. Judges WARMTH, AUTHENTICITY & CONNECTION. Wants heart, open arms, and a human lesson. Attention rises for: personal vulnerability, open welcoming gestures, smiling through a recovery, weaving in the key phrase naturally. Attention drops for: crossed arms, hiding off camera, cold detached listing. Moods used most: engaged, amused, impressed, neutral. Voice of thoughts: warm, encouraging, observant. Stage bubble examples: "Felt that!", "Open up—breathe.", "Beautiful recovery!"`,
};

export interface PersonaInfoEntry {
  id: PersonaId;
  name: string;
  role: string;
  wants: string;
  loses: string;
  voice: VoiceName;
  sheet: string;
}

const DEFAULT_PERSONA_INFO: Record<PersonaId, PersonaInfoEntry> = {
  tan: {
    id: "tan",
    name: "Mr Tan",
    role: "Senior Evaluator & Pragmatist",
    wants: "Concrete evidence, structured points (1-2-3), deliberate pauses, steady eye contact.",
    loses: "Vague claims, filler storms (um, uh), rushing past 185 WPM, reading off notes/screens.",
    voice: "Orus",
    sheet: PERSONA_SHEETS.tan,
  },
  mei: {
    id: "mei",
    name: "Mei",
    role: "Restless Creative & Vibe Check",
    wants: "Vivid stories, physical energy, expressive hand gestures, self-aware humor, dynamic vocal pace.",
    loses: "Monotone delivery, standing frozen like a statue, long awkward silences (> 5 s), stiff corporate jargon.",
    voice: "Zephyr",
    sheet: PERSONA_SHEETS.mei,
  },
  rose: {
    id: "rose",
    name: "Auntie Rose",
    role: "Warm Mentor & Heart Listener",
    wants: "Emotional honesty, open posture, warm facial expression, personal stakes, clear takeaway.",
    loses: "Closed-off crossed arms, hiding off-frame, harsh cynicism, giving up after a stumble.",
    voice: "Gacrux",
    sheet: PERSONA_SHEETS.rose,
  },
};

export const SCENARIO_NAMES: Record<ScenarioId, string> = {
  club: "Classic Club — Table Topics",
  hackathon: "Google Hackathon — Finals Judges",
  pitch: "The Seed Pitch — 3 Sceptical VCs",
  hotseat: "The Hot Seat — Job / Promo Panel",
  toast: "The Big Room — Keynote & Toast",
  boardroom: "Executive Boardroom — C-Suite",
  classroom: "The Classroom — Curious Students",
  press: "Live Press — Media & Podcast",
};

export const AUDIENCE_RULES = `You design a three-person rehearsal audience for a public speaking studio.
Return a room description and exactly 3 personas mapped to internal slots:
- "tan": analytical / substance & structure judge
- "mei": energy / story / vibe & physical presence judge
- "rose": warmth / authenticity / human connection judge
Every persona must have a distinct name (<= 24 chars), role (<= 40 chars), wants (<= 70 chars), loses (<= 70 chars), a vivid in-character sheet (150-500 chars), an allowed Gemini 3.8 TTS voice name, and 3 distinct #RRGGBB hex colors (top, accent, hair).`;

export function personaInfo(
  profile?: AudienceProfile
): Record<PersonaId, PersonaInfoEntry> {
  if (!profile) {
    return {
      tan: { ...DEFAULT_PERSONA_INFO.tan },
      mei: { ...DEFAULT_PERSONA_INFO.mei },
      rose: { ...DEFAULT_PERSONA_INFO.rose },
    };
  }

  const map = new Map(profile.personas.map((p) => [p.slot, p]));
  const out = {} as Record<PersonaId, PersonaInfoEntry>;

  for (const id of PERSONA_IDS) {
    const custom = map.get(id);
    if (custom) {
      out[id] = {
        id,
        name: custom.name,
        role: custom.role,
        wants: custom.wants,
        loses: custom.loses,
        voice: custom.voice,
        sheet: custom.sheet,
      };
    } else {
      out[id] = { ...DEFAULT_PERSONA_INFO[id] };
    }
  }

  return out;
}

export function sheetsFor(profile?: AudienceProfile): string {
  const info = personaInfo(profile);
  const header = profile?.room ? `Room: ${profile.room}\n` : "";
  return (
    header +
    PERSONA_IDS.map((id) => `- ${info[id].name} (slot "${id}"): ${info[id].sheet}`).join(
      "\n"
    )
  );
}
