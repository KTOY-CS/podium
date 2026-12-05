import {
  PERSONA_IDS,
  SCENARIO_IDS,
  type AudienceProfile,
  type PersonaId,
  type PresetId,
  type ScenarioId,
  type VoiceName,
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
  voice?: VoiceName;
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
  hackathon: {
    id: "hackathon",
    name: "Google Hackathon — Finals Judges",
    subtitle: "2–3 min finals pitch judged on Gemini depth, live demo magic, and impact",
    defaultPresetId: "pitch",
    forceQna: true,
    keyPhraseLabel: "Gemini Edge",
    samplePrompts: [
      {
        topic:
          "Pitch your hackathon build in 2 minutes: the painful problem, the live Gemini magic, and why it actually works.",
        wordOfDay: "grounded in real time",
        meaning: "verifiable live AI behavior instead of scripted slides",
      },
      {
        topic:
          "Show how combining voice, vision, and structured reasoning solves a problem text-only chatbots cannot touch.",
        wordOfDay: "multimodal loop",
        meaning: "continuous feedback across audio, video, and live UI",
      },
      {
        topic:
          "Defend your architecture to the judges: what breaks first at scale, and how your guardrails keep users trusting it.",
        wordOfDay: "zero hallucination claims",
        meaning: "every AI statement checked against real evidence",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: "Dr. Kenji Sato",
        role: "Staff AI Engineer (Architecture)",
        wants: "Real technical depth, grounded outputs, clean live demo, no hype.",
        loses: "Thin prompt wrappers, hand-waving latency or hallucinations.",
        voice: "Orus",
        colors: { top: "#1A73E8", accent: "#FBBC04", hair: "#2F3542" },
      },
      mei: {
        slot: "mei",
        name: "Priya Nair",
        role: "Developer Advocate (Live Demo)",
        wants: "Instant 'aha!' demo moment, expressive energy, crisp UX story.",
        loses: "Reading slides instead of demoing, slow setup, dry jargon.",
        voice: "Laomedeia",
        colors: { top: "#1E8E3E", accent: "#4285F4", hair: "#1F2233" },
      },
      rose: {
        slot: "rose",
        name: "Elena Vance",
        role: "Product Director (User Impact)",
        wants: "Clear human pain, real-world usefulness, memorable closing line.",
        loses: "Tech for tech's sake, unclear audience, rushed ending.",
        voice: "Sulafat",
        colors: { top: "#D93025", accent: "#FBBC04", hair: "#4F3B52" },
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
        voice: "Algenib",
        colors: { top: "#24305E", accent: "#D9A441", hair: "#3A3F52" },
      },
      mei: {
        slot: "mei",
        name: "Associate Chloe",
        role: "Seed Associate (Product & Demo)",
        wants: "Founder energy, sharp demo hook, memorable customer story.",
        loses: "Dry jargon, stiff delivery, reading off a deck.",
        voice: "Aoede",
        colors: { top: "#1F5D6B", accent: "#5FD6B4", hair: "#1D2030" },
      },
      rose: {
        slot: "rose",
        name: "Angel Maya",
        role: "Operator Angel (Founder-Market Fit)",
        wants: "Authentic founder-market story, customer empathy, resilience.",
        loses: "Cynical hype, ignoring user pain, defensive tone.",
        voice: "Gacrux",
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
        voice: "Algenib",
        colors: { top: "#333F6E", accent: "#E8B94F", hair: "#4C5066" },
      },
      mei: {
        slot: "mei",
        name: "Cousin Jade",
        role: "Front-Row Spark (Laughs & Energy)",
        wants: "Big laughs, playful acting-out, lively pacing.",
        loses: "Reading a stiff card, monotone delivery, dead air.",
        voice: "Laomedeia",
        colors: { top: "#257072", accent: "#5FD6B4", hair: "#1F2233" },
      },
      rose: {
        slot: "rose",
        name: "Grandma Rose",
        role: "Heart of the Room (Warmth)",
        wants: "Genuine emotion, open arms, a toast people remember.",
        loses: "Sarcasm without warmth, rushing the heartfelt ending.",
        voice: "Gacrux",
        colors: { top: "#8C3B63", accent: "#FF94B7", hair: "#6B5A6E" },
      },
    },
  },
  boardroom: {
    id: "boardroom",
    name: "Executive Boardroom — C-Suite",
    subtitle: "High-level strategy review focused on ROI, risk, and clear decisions",
    defaultPresetId: "pitch",
    forceQna: true,
    keyPhraseLabel: "Bottom Line",
    samplePrompts: [
      {
        topic:
          "Recommend whether we double down on our core product or fund a risky new AI bet this quarter.",
        wordOfDay: "clear ROI",
        meaning: "measurable return that justifies the investment",
      },
      {
        topic:
          "Deliver a 2-minute post-mortem on a missed quarterly target and the exact plan to recover.",
        wordOfDay: "root cause",
        meaning: "the real underlying bottleneck, not surface symptoms",
      },
      {
        topic:
          "Convince the executive team to kill a popular legacy feature so engineering can ship twice as fast.",
        wordOfDay: "opportunity cost",
        meaning: "what we give up by keeping low-leverage work alive",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: "CFO Marcus",
        role: "Chief Financial Officer (ROI & Risk)",
        wants: "Bottom-line-up-front, hard numbers, explicit downside risks.",
        loses: "Burying the ask, soft estimates, defensive hedging.",
        colors: { top: "#1E293B", accent: "#E8B94F", hair: "#334155" },
      },
      mei: {
        slot: "mei",
        name: "VP Lin",
        role: "VP of Product (Speed & Traction)",
        wants: "Sharp customer signal, fast execution plan, crisp prioritization.",
        loses: "Committee-speak, bloated roadmaps, low urgency.",
        colors: { top: "#0F766E", accent: "#5FD6B4", hair: "#1F2233" },
      },
      rose: {
        slot: "rose",
        name: "CPO Nora",
        role: "Chief People Officer (Alignment)",
        wants: "Team sustainability, clear ownership, unifying north star.",
        loses: "Ignoring burnout, blaming other teams, cold detachment.",
        colors: { top: "#7C2D55", accent: "#FF94B7", hair: "#524156" },
      },
    },
  },
  classroom: {
    id: "classroom",
    name: "The Classroom — Curious Students",
    subtitle: "Teach a complex idea simply with analogies, energy, and clarity",
    defaultPresetId: "tableTopics",
    forceQna: false,
    keyPhraseLabel: "Core Concept",
    samplePrompts: [
      {
        topic:
          "Explain how large language models learn from data to a room of curious beginners using zero jargon.",
        wordOfDay: "mental model",
        meaning: "a simple picture that makes a complex idea click",
      },
      {
        topic:
          "Teach one concept from your field in 90 seconds using a physical gesture or everyday analogy.",
        wordOfDay: "for example",
        meaning: "grounding an abstract rule in something tangible",
      },
      {
        topic:
          "Share why a famous failure in science or design taught us more than the successes.",
        wordOfDay: "iterate",
        meaning: "test, learn, and refine step by step",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: "Prof. Alverez",
        role: "Faculty Mentor (Accuracy)",
        wants: "Accurate foundations, logical scaffolding, clean definitions.",
        loses: "Oversimplifying into falsehoods, skipping key steps.",
        voice: "Sadaltager",
        colors: { top: "#3F4E6C", accent: "#8DB4FF", hair: "#4A4E63" },
      },
      mei: {
        slot: "mei",
        name: "Sam (Back Row)",
        role: "Restless Student (Analogies)",
        wants: "Vivid everyday examples, physical demos, brisk pacing.",
        loses: "Wall-of-text definitions, monotone lecturing, standing still.",
        voice: "Puck",
        colors: { top: "#2563EB", accent: "#5FD6B4", hair: "#1E2233" },
      },
      rose: {
        slot: "rose",
        name: "Maya (Front Row)",
        role: "Eager Learner (Connection)",
        wants: "Warm encouragement, relatable takeaways, inviting questions.",
        loses: "Condescending tone, rushing past confusion.",
        voice: "Leda",
        colors: { top: "#9D174D", accent: "#F5C451", hair: "#4C3A4E" },
      },
    },
  },
  press: {
    id: "press",
    name: "Live Press — Media & Podcast",
    subtitle: "Fast-paced interview room built for quotable soundbites and composure",
    defaultPresetId: "tableTopics",
    forceQna: true,
    keyPhraseLabel: "Soundbite",
    samplePrompts: [
      {
        topic:
          "You are live on a tech podcast: explain what makes your launch genuinely different in one memorable clip.",
        wordOfDay: "built for humans",
        meaning: "a crisp quotable line listeners remember after the show",
      },
      {
        topic:
          "A reporter asks about your biggest public criticism—respond calmly and bridge back to your core mission.",
        wordOfDay: "here is what matters",
        meaning: "a confident pivot phrase back to your main message",
      },
      {
        topic:
          "Summarize the future of your industry in 90 seconds so a general audience actually cares.",
        wordOfDay: "in plain English",
        meaning: "cutting through hype with clear, everyday language",
      },
    ],
    personaOverrides: {
      tan: {
        slot: "tan",
        name: "Host Derek",
        role: "Investigative Anchor (Receipts)",
        wants: "Direct answers, verifiable facts, calm poise under pressure.",
        loses: "Evasive PR spin, dodged questions, nervous rambling.",
        voice: "Charon",
        colors: { top: "#273459", accent: "#8DB4FF", hair: "#353B4E" },
      },
      mei: {
        slot: "mei",
        name: "Producer Zoe",
        role: "Podcast Producer (Clip-Worthy)",
        wants: "Punchy soundbites, vivid stories, lively conversational spark.",
        loses: "Stiff rehearsed scripts, flat energy, long windups.",
        voice: "Zephyr",
        colors: { top: "#0D9488", accent: "#F5C451", hair: "#1B1E2E" },
      },
      rose: {
        slot: "rose",
        name: "Editor Claire",
        role: "Community Editor (Authenticity)",
        wants: "Human stakes, honest reflection, relatable warmth.",
        loses: "Robotic talking points, dismissive attitude.",
        voice: "Vindemiatrix",
        colors: { top: "#881337", accent: "#FF94B7", hair: "#5A465C" },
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
        voice: override.voice ?? base.voice,
        colors: override.colors ?? base.colors,
      };
    }),
  };
}
