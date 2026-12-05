import {
  PERSONA_IDS,
  SCENARIO_IDS,
  type AudienceProfile,
  type PersonaId,
  type PresetId,
  type ScenarioId,
} from "./schemas.js";
import { PERSONAS, type PersonaColors } from "./personas.js";

export { SCENARIO_IDS, type ScenarioId };

export interface ScenarioSamplePrompt {
  topic: string;
  wordOfDay: string;
  meaning: string;
}

export interface ScenarioPersonaOverride {
  slot: PersonaId;
  name: string;
  role: string;
  wants: string;
  loses: string;
  colors?: PersonaColors;
}

export interface ScenarioRoom {
  id: ScenarioId;
  name: string;
  subtitle: string;
  defaultPresetId: PresetId;
  forceQna: boolean;
  keyPhraseLabel: string;
  samplePrompts: ScenarioSamplePrompt[];
  personaOverrides: Record<PersonaId, ScenarioPersonaOverride>;
}

export const SCENARIOS: Record<ScenarioId, ScenarioRoom> = {
  club: {
    id: "club",
    name: "Classic Club — Table Topics",
    subtitle: "Impromptu 1–2 min club rehearsal with your classic front row",
    defaultPresetId: "tableTopics",
    forceQna: false,
    keyPhraseLabel: "Word of the Day",
    samplePrompts: [
      {
        topic:
          "Tell us about a small mistake that quietly changed how you make decisions today.",
        wordOfDay: "resilient",
        meaning: "able to bounce back quickly after a setback",
      },
      {
        topic:
          "If you could unlearn one habit you picked up in school, what would it be and why?",
        wordOfDay: "candid",
        meaning: "honest and direct without hiding behind polish",
      },
      {
        topic:
          "Describe a moment when someone unexpected gave you the exact advice you needed.",
        wordOfDay: "catalyst",
        meaning: "a spark that sets meaningful change in motion",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: PERSONAS.tan.name,
        role: PERSONAS.tan.role,
        wants: PERSONAS.tan.wants,
        loses: PERSONAS.tan.loses,
      },
      mei: {
        slot: "mei",
        name: PERSONAS.mei.name,
        role: PERSONAS.mei.role,
        wants: PERSONAS.mei.wants,
        loses: PERSONAS.mei.loses,
      },
      rose: {
        slot: "rose",
        name: PERSONAS.rose.name,
        role: PERSONAS.rose.role,
        wants: PERSONAS.rose.wants,
        loses: PERSONAS.rose.loses,
      },
    },
  },
  pitch: {
    id: "pitch",
    name: "The Seed Pitch — 3 Sceptical VCs",
    subtitle: "2–3 min investor pitch under sharp questions and demo scrutiny",
    defaultPresetId: "pitch",
    forceQna: false,
    keyPhraseLabel: "Key Metric / Ask",
    samplePrompts: [
      {
        topic:
          "Pitch a tool you wish existed last month, why incumbents miss it, and why now.",
        wordOfDay: "40% retention",
        meaning: "concrete proof that users keep coming back",
      },
      {
        topic:
          "Convince three seed partners to back your team before you have a finished product.",
        wordOfDay: "payback period",
        meaning: "how quickly customer revenue recovers acquisition cost",
      },
      {
        topic:
          "Explain a painful everyday workflow and how your wedge wins the whole category.",
        wordOfDay: "net dollar retention",
        meaning: "expansion revenue from existing customers over time",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: "Partner Victor",
        role: "Managing Partner (Unit Economics)",
        wants: "Unit economics, hard traction numbers, defensible moat.",
        loses: "Hand-waving TAM slides, dodged pricing questions.",
        colors: { top: "#24305E", accent: "#D9A441", hair: "#3A3F52" },
      },
      mei: {
        slot: "mei",
        name: "Associate Chloe",
        role: "Seed Associate (Product & Demo)",
        wants: "Founder energy, sharp demo hook, memorable customer story.",
        loses: "Dry jargon, stiff delivery, reading off a deck.",
        colors: { top: "#1F5D6B", accent: "#5FD6B4", hair: "#1D2030" },
      },
      rose: {
        slot: "rose",
        name: "Angel Maya",
        role: "Operator Angel (Founder-Market Fit)",
        wants: "Authentic founder-market story, customer empathy, resilience.",
        loses: "Cynical hype, ignoring user pain, defensive tone.",
        colors: { top: "#7A365A", accent: "#FF94B7", hair: "#4D3B4F" },
      },
    },
  },
  hotseat: {
    id: "hotseat",
    name: "The Hot Seat — Job / Promo Panel",
    subtitle: "High-stakes interview or promotion story with mandatory Q&A",
    defaultPresetId: "tableTopics",
    forceQna: true,
    keyPhraseLabel: "Power Verb",
    samplePrompts: [
      {
        topic:
          "Walk us through a project that went off the rails and how you turned it around.",
        wordOfDay: "spearheaded",
        meaning: "took visible ownership and led the turnaround",
      },
      {
        topic:
          "Tell us about a time you disagreed with a senior stakeholder and changed their mind.",
        wordOfDay: "aligned",
        meaning: "brought competing viewpoints onto a shared plan",
      },
      {
        topic:
          "Describe the hardest trade-off you made under a tight deadline and its measurable outcome.",
        wordOfDay: "delivered",
        meaning: "shipped concrete, verifiable results on time",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: "VP Hiring",
        role: "VP of Hiring (Measurable Impact)",
        wants: "Clear STAR structure, measurable impact, calm composure.",
        loses: "Vague 'we' statements, rambling without an outcome.",
        colors: { top: "#2B3863", accent: "#8DB4FF", hair: "#3B4055" },
      },
      mei: {
        slot: "mei",
        name: "Tech Lead",
        role: "Staff Tech Lead (Clarity & Ownership)",
        wants: "Crisp technical clarity, direct ownership, honest trade-offs.",
        loses: "Buzzword bingo, dodging follow-up details.",
        colors: { top: "#21616A", accent: "#5FD6B4", hair: "#1B1E2E" },
      },
      rose: {
        slot: "rose",
        name: "People Partner",
        role: "People Partner (Team Leadership)",
        wants: "Team empathy, conflict maturity, coaching mindset.",
        loses: "Blaming teammates, closed-off posture, rigid tone.",
        colors: { top: "#823A61", accent: "#FF94B7", hair: "#564358" },
      },
    },
  },
  toast: {
    id: "toast",
    name: "The Big Room — Keynote & Toast",
    subtitle: "2–3 min celebratory toast or keynote built for laughs and heart",
    defaultPresetId: "pitch",
    forceQna: false,
    keyPhraseLabel: "Signature Phrase",
    samplePrompts: [
      {
        topic:
          "Deliver a toast honoring a friend or mentor who never realizes how much they mean to the room.",
        wordOfDay: "here's to the quiet builders",
        meaning: "a memorable refrain to anchor your toast",
      },
      {
        topic:
          "Open a community celebration with a funny true story that lands on a heartfelt wish.",
        wordOfDay: "better together",
        meaning: "a warm callback phrase the whole room remembers",
      },
      {
        topic:
          "Give a two-minute keynote kickoff about why showing up imperfectly beats waiting for perfection.",
        wordOfDay: "start before you're ready",
        meaning: "a punchy takeaway line to close the room",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: "Uncle Arthur",
        role: "Family Elder (Structure & Brevity)",
        wants: "Tight structure, clean punchlines, knowing when to land.",
        loses: "Inside jokes nobody gets, dragging past the climax.",
        colors: { top: "#333F6E", accent: "#E8B94F", hair: "#4C5066" },
      },
      mei: {
        slot: "mei",
        name: "Cousin Jade",
        role: "Front-Row Spark (Laughs & Energy)",
        wants: "Big laughs, playful acting-out, lively pacing.",
        loses: "Reading a stiff card, monotone delivery, dead air.",
        colors: { top: "#257072", accent: "#5FD6B4", hair: "#1F2233" },
      },
      rose: {
        slot: "rose",
        name: "Grandma Rose",
        role: "Heart of the Room (Warmth)",
        wants: "Genuine emotion, open arms, a toast people remember.",
        loses: "Sarcasm without warmth, rushing the heartfelt ending.",
        colors: { top: "#8C3B63", accent: "#FF94B7", hair: "#6B5A6E" },
      },
    },
  },
};

export const SCENARIO_LIST: ScenarioRoom[] = SCENARIO_IDS.map(
  (id) => SCENARIOS[id]
);

export function getScenario(id: ScenarioId): ScenarioRoom {
  return SCENARIOS[id];
}

export function scenarioToAudienceProfile(id: ScenarioId): AudienceProfile {
  const scenario = SCENARIOS[id];
  return {
    room: scenario.name,
    personas: PERSONA_IDS.map((slot) => {
      const base = PERSONAS[slot];
      const override = scenario.personaOverrides[slot];
      return {
        slot,
        name: override.name,
        role: override.role,
        wants: override.wants,
        loses: override.loses,
        sheet: `${override.name} (id "${slot}"), ${override.role}. Wants: ${override.wants} Loses them: ${override.loses}`,
        voice: base.voice,
        colors: override.colors ?? base.colors,
      };
    }),
  };
}
