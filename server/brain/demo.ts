import {
  AREAS,
  type AudienceProfile,
  type CurveballModel,
  type CurveballRequest,
  type EvaluateRequest,
  type Evaluation,
  type EvaluationModel,
  type FlawedSpeech,
  type GradeRequest,
  type GradeResult,
  type QuestionModel,
  type QuestionRequest,
  type RetakeCompareModel,
  type RetakeCompareRequest,
  type RetakeModel,
  type RetakeRequest,
  type ScenarioId,
  type TopicModel,
  type TtsRequest,
  type WindowModel,
  type WindowRequest,
  type WindowResult,
} from "../../shared/schemas.js";
import { postEvaluation, postGrade, postWindow } from "../lib/post.js";
import { pickLowestAttentionPersona } from "../prompts/index.js";
import type { Brain } from "./types.js";

const DEMO_TOPICS: TopicModel[] = [
  {
    topic:
      "Tell us about a small, overlooked mistake that ended up teaching you a lesson you still use today.",
    wordOfDay: "resilient",
    meaning: "able to recover quickly and stay steady under pressure",
  },
  {
    topic:
      "Pitch an everyday object on your desk as if it were the breakthrough product of the decade.",
    wordOfDay: "frictionless",
    meaning: "smooth and effortless with zero wasted steps",
  },
  {
    topic:
      "If you could rewrite one unspoken rule at your workplace or school, what would it be and why?",
    wordOfDay: "candor",
    meaning: "honest, direct speech delivered without malice",
  },
  {
    topic:
      "Describe a moment when a plan fell apart in public and you had to improvise on the spot.",
    wordOfDay: "pivotal",
    meaning: "decisive enough to change the direction of what follows",
  },
  {
    topic:
      "What is a piece of advice you once ignored, only to realize years later it was completely right?",
    wordOfDay: "hindsight",
    meaning: "clear understanding of an event only after it has happened",
  },
  {
    topic:
      "Convince this room why the best conversations happen when everyone puts their phone face down.",
    wordOfDay: "presence",
    meaning: "giving your full, undivided attention to the moment",
  },
];

const DEMO_CURVEBALLS: CurveballModel[] = [
  {
    kind: "physical",
    text: "Your slides just died—use both hands to show us the scale!",
  },
  {
    kind: "verbal",
    text: "A sceptic in row two whispers: 'Give me one real number!'",
  },
  {
    kind: "physical",
    text: "Lean in close and deliver your next sentence like a secret!",
  },
  {
    kind: "verbal",
    text: "You only have 15 seconds left—jump straight to your sharpest takeaway!",
  },
];

/**
 * Scripted 10-clip Mount Kinabalu boots story:
 * - Clip 4 (index 3): jokeLanded = true
 * - Clip 6 (index 5): wordOfDay "resilient"
 * - 5 fillers total across the 10 clips (um, uh, er, um, ah)
 * - Expressive body acts: open_arms, finger_count, lean_in, dramatic_act_out, nod_emphasis
 */
const DEMO_SCRIPT: WindowModel[] = [
  {
    transcript:
      "Last October I stood at the foot of Mount Kinabalu wearing brand new boots I had never broken in.",
    fillers: [],
    bodyAct: "open_arms",
    bodyNote: "Opened both arms wide to frame the mountain",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: 6,
        mood: "engaged",
        stageBubble: "Specific setting—good start.",
        innerThought: "Concrete time and place right away, I know where we are.",
      },
      {
        personaId: "mei",
        delta: 7,
        mood: "engaged",
        stageBubble: "Ooh, Mount Kinabalu!",
        innerThought: "Brand new boots on a mountain? I already sense disaster.",
      },
      {
        personaId: "rose",
        delta: 6,
        mood: "engaged",
        stageBubble: "Love that open posture!",
        innerThought: "Such a welcoming opening gesture, the whole room leaned in.",
      },
    ],
  },
  {
    transcript:
      "Um, my guide glanced at the shiny leather and quietly asked if I had packed extra bandages.",
    fillers: [{ word: "um", offsetSec: 0.4 }],
    bodyAct: "nod_emphasis",
    bodyNote: "Steady nod with direct lens eye contact",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: -2,
        mood: "neutral",
        stageBubble: "Watch the 'um'.",
        innerThought: "Good detail with the guide, just trim that opening filler.",
      },
      {
        personaId: "mei",
        delta: 4,
        mood: "amused",
        stageBubble: "Haha, ominous guide!",
        innerThought: "The guide asking about bandages is such a vivid character beat.",
      },
      {
        personaId: "rose",
        delta: 3,
        mood: "engaged",
        stageBubble: "",
        innerThought: "I can picture that mountain guide smiling knowingly.",
      },
    ],
  },
  {
    transcript:
      "I told myself three things: tighten the laces, ignore the blisters, and never look down at the steps.",
    fillers: [],
    bodyAct: "finger_count",
    bodyNote: "Counted three clear points on fingers",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: 10,
        mood: "impressed",
        stageBubble: "Clean 1-2-3 structure!",
        innerThought: "Counting three crisp rules on fingers made the structure effortless.",
      },
      {
        personaId: "mei",
        delta: 5,
        mood: "engaged",
        stageBubble: "Love the finger count!",
        innerThought: "Good physical rhythm—hands are actually doing storytelling work.",
      },
      {
        personaId: "rose",
        delta: 4,
        mood: "engaged",
        stageBubble: "",
        innerThought: "That stubborn optimism feels so relatable and human.",
      },
    ],
  },
  {
    transcript:
      "By kilometer four my boots squeaked so loudly that a mountain squirrel actually stopped to judge my footwear.",
    fillers: [],
    bodyAct: "dramatic_act_out",
    bodyNote: "Mimed squeaking boots with a deadpan shrug",
    eyeContact: true,
    jokeLanded: true,
    reactions: [
      {
        personaId: "tan",
        delta: 7,
        mood: "amused",
        stageBubble: "Good timing there.",
        innerThought: "Unexpected punchline—and the short beat before 'judge' sold it.",
      },
      {
        personaId: "mei",
        delta: 13,
        mood: "amused",
        stageBubble: "Haha, the judging squirrel!",
        innerThought: "That deadpan shrug on the squirrel line completely won me over.",
      },
      {
        personaId: "rose",
        delta: 10,
        mood: "amused",
        stageBubble: "Haha, felt that!",
        innerThought: "Self-deprecating humor warms a room faster than anything else.",
      },
    ],
  },
  {
    transcript:
      "Uh, at the halfway hut my heels were raw, and er, I seriously considered turning right back down.",
    fillers: [
      { word: "uh", offsetSec: 0.3 },
      { word: "er", offsetSec: 3.1 },
    ],
    bodyAct: "reading_notes",
    bodyNote: "Glanced down briefly while recounting the hut",
    eyeContact: false,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: -6,
        mood: "sceptical",
        stageBubble: "Eyes up, cut fillers.",
        innerThought: "Two fillers and eyes dropped—own the vulnerable beat directly.",
      },
      {
        personaId: "mei",
        delta: -3,
        mood: "neutral",
        stageBubble: "Stay with us!",
        innerThought: "Don't look down right when the stakes get real!",
      },
      {
        personaId: "rose",
        delta: 2,
        mood: "engaged",
        stageBubble: "Honest moment—breathe.",
        innerThought: "I appreciate the honesty about wanting to quit at halfway.",
      },
    ],
  },
  {
    transcript:
      "That was when my guide handed me duct tape and said being resilient means preparing before the climb starts.",
    fillers: [],
    bodyAct: "lean_in",
    bodyNote: "Leaned closer to camera for the guide's line",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: 9,
        mood: "impressed",
        stageBubble: "Sharp word-of-day weave!",
        innerThought: "Wove 'resilient' into the guide's quote naturally without forcing it.",
      },
      {
        personaId: "mei",
        delta: 9,
        mood: "impressed",
        stageBubble: "Whoa, that lean-in!",
        innerThought: "Leaning in on the duct tape wisdom pulled the whole room forward.",
      },
      {
        personaId: "rose",
        delta: 9,
        mood: "impressed",
        stageBubble: "Beautiful mentor moment!",
        innerThought: "You can feel the warmth and respect for the guide in that line.",
      },
    ],
  },
  {
    transcript:
      "Um, we taped both heels in two minutes, stepped back into the cold wind, and kept climbing step by step.",
    fillers: [{ word: "um", offsetSec: 0.2 }],
    bodyAct: "none",
    bodyNote: "Steady upright posture",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: 2,
        mood: "engaged",
        stageBubble: "",
        innerThought: "Two minutes is a crisp detail; just drop the starting 'um'.",
      },
      {
        personaId: "mei",
        delta: 3,
        mood: "engaged",
        stageBubble: "",
        innerThought: "Good momentum returning—let's see the summit payoff.",
      },
      {
        personaId: "rose",
        delta: 4,
        mood: "engaged",
        stageBubble: "Keep going!",
        innerThought: "Stepping back into the cold wind shows real grit.",
      },
    ],
  },
  {
    transcript:
      "At five forty in the morning we reached Low's Peak just as orange sunlight spilled across the clouds.",
    fillers: [],
    bodyAct: "open_arms",
    bodyNote: "Swept arms open to paint the sunrise horizon",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: 6,
        mood: "engaged",
        stageBubble: "Vivid timestamp—5:40 AM.",
        innerThought: "Giving the exact time makes the summit feel earned and real.",
      },
      {
        personaId: "mei",
        delta: 8,
        mood: "impressed",
        stageBubble: "Cinematic horizon gesture!",
        innerThought: "Sweeping both hands across the clouds painted the whole scene.",
      },
      {
        personaId: "rose",
        delta: 8,
        mood: "impressed",
        stageBubble: "Chills—what a view!",
        innerThought: "I could almost feel that sunrise warmth right from my chair.",
      },
    ],
  },
  {
    transcript:
      "Ah, now before any big presentation I test my gear, rehearse out loud, and break in my boots early.",
    fillers: [{ word: "ah", offsetSec: 0.3 }],
    bodyAct: "finger_count",
    bodyNote: "Ticked off three practical habits",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: 7,
        mood: "impressed",
        stageBubble: "Strong callback!",
        innerThought: "Connecting mountain boots back to rehearsals ties the arc together.",
      },
      {
        personaId: "mei",
        delta: 5,
        mood: "engaged",
        stageBubble: "Nice full-circle tie-in!",
        innerThought: "Clean callback without dragging—land the final line strong.",
      },
      {
        personaId: "rose",
        delta: 6,
        mood: "engaged",
        stageBubble: "",
        innerThought: "Such a practical takeaway everyone in this room can use tomorrow.",
      },
    ],
  },
  {
    transcript:
      "Because confidence on the mountain is never luck—it is the quiet miles you walk before anyone is watching.",
    fillers: [],
    bodyAct: "nod_emphasis",
    bodyNote: "Held steady eye contact through the final beat",
    eyeContact: true,
    jokeLanded: false,
    reactions: [
      {
        personaId: "tan",
        delta: 9,
        mood: "impressed",
        stageBubble: "Memorable closer!",
        innerThought: "Crisp contrast and a clean stop—no trailing off at the end.",
      },
      {
        personaId: "mei",
        delta: 8,
        mood: "impressed",
        stageBubble: "Mic-drop finish!",
        innerThought: "That last sentence deserves a genuine pause and applause.",
      },
      {
        personaId: "rose",
        delta: 10,
        mood: "impressed",
        stageBubble: "Bravo—truly moving!",
        innerThought: "Warm, grounded, and earned from the very first sentence.",
      },
    ],
  },
];

const DEMO_FLAWED_SPEECH: FlawedSpeech = {
  title: "Why Remote Meetings Need Better Rules",
  script:
    "Picture this: it is Monday at 9 AM, your coffee is still steaming, and you open a calendar packed with seven back-to-back video calls. Um, like, honestly, um, everyone knows that ninety-two percent of meetings are completely pointless, right? Wait—speaking of calendars, last weekend I reorganized my entire kitchen pantry by color, which took three hours and my cat knocked over the pasta jar anyway. Anyway, back to work: I think teams should send shorter emails, maybe use agendas, or something like that. Look, when my own team tried a 25-minute default last month, people actually smiled at the end of standup because they got five minutes to breathe. So yeah, um, that's basically all I had, I guess, thanks.",
  flaws: [
    {
      id: "f1",
      label: "Opening filler cluster",
      evidence: "Um, like, honestly, um, everyone knows",
      keywords: ["filler", "um", "like", "hesitation"],
    },
    {
      id: "f2",
      label: "Unproved made-up statistic",
      evidence: "ninety-two percent of meetings are completely pointless",
      keywords: ["stat", "percent", "92", "evidence", "proof", "claim"],
    },
    {
      id: "f3",
      label: "Off-topic pantry & cat tangent",
      evidence: "reorganized my entire kitchen pantry by color",
      keywords: ["tangent", "pantry", "cat", "off-topic", "ramble", "focus"],
    },
    {
      id: "f4",
      label: "Weak, trailing-off closing",
      evidence: "that's basically all I had, I guess, thanks",
      keywords: ["closing", "ending", "trail", "weak", "finish", "call to action"],
    },
  ],
  strengths: [
    "Vivid Monday 9 AM steaming-coffee opening hook",
    "Concrete personal example of the 25-minute standup experiment",
  ],
};

export class DemoBrain implements Brain {
  readonly name = "demo" as const;
  private topicCursor = 0;
  private curveballCursor = 0;

  async topic(scenarioId: ScenarioId = "club"): Promise<TopicModel> {
    if (scenarioId === "hackathon") {
      return {
        topic:
          "Pitch your Google Hackathon build in 2 minutes: the real user pain, the live Gemini magic, and why judges can trust it.",
        wordOfDay: "grounded in real time",
        meaning: "every AI claim verified live against real user input",
      };
    }
    const scenarioOffset =
      scenarioId === "pitch" || scenarioId === "boardroom"
        ? 1
        : scenarioId === "hotseat" || scenarioId === "press"
          ? 2
          : scenarioId === "toast"
            ? 5
            : scenarioId === "classroom"
              ? 3
              : 0;
    const picked =
      DEMO_TOPICS[(this.topicCursor + scenarioOffset) % DEMO_TOPICS.length];
    this.topicCursor += 1;
    return { ...picked };
  }

  async window(req: WindowRequest): Promise<WindowResult> {
    const idx = Math.max(0, Math.floor(req.startSec / 6)) % DEMO_SCRIPT.length;
    const base = DEMO_SCRIPT[idx];
    const cloned: WindowModel = {
      ...base,
      fillers: base.fillers.map((f) => ({ ...f })),
      reactions: base.reactions.map((r) => ({ ...r })),
    };
    return postWindow(cloned, req);
  }

  async curveball(req: CurveballRequest): Promise<CurveballModel> {
    const pool = req.cameraOn
      ? DEMO_CURVEBALLS
      : DEMO_CURVEBALLS.filter((c) => c.kind === "verbal");
    const picked = pool[this.curveballCursor % pool.length];
    this.curveballCursor += 1;
    return { ...picked };
  }

  async question(req: QuestionRequest): Promise<QuestionModel> {
    const personaId = pickLowestAttentionPersona(req.finalAttention);
    const byPersona: Record<typeof personaId, string> = {
      tan: `<throat-clearing> You made a strong point on "${req.topic.slice(0, 48)}", <short pause> but what single concrete habit would you tell a first-time speaker to try tomorrow?`,
      mei: `<short pause> Wait—I loved the energy, but if you had to act out the turning point of your story in five seconds flat, what moment would you pick?`,
      rose: `<short pause> Thank you for sharing so openly! How did that experience change the way you encourage teammates who feel nervous before going on stage?`,
    };
    return {
      personaId,
      question: byPersona[personaId],
    };
  }

  async evaluate(req: EvaluateRequest): Promise<Evaluation> {
    const nonEmptyWindows = req.windows.filter((w) => w.transcript.trim().length > 0);
    const firstWin = nonEmptyWindows[0];
    const midWin = nonEmptyWindows[Math.floor(nonEmptyWindows.length / 2)] ?? firstWin;
    const lastWin = nonEmptyWindows[nonEmptyWindows.length - 1] ?? firstWin;

    const excerpt = (text: string | undefined, maxWords = 10): string => {
      if (!text) return "";
      return text.trim().split(/\s+/).slice(0, maxWords).join(" ");
    };

    const totalFillers = req.windows.reduce((acc, w) => acc + w.fillers.length, 0);
    const fillerWin = req.windows.find((w) => w.fillers.length > 0) ?? midWin;

    const model: EvaluationModel = {
      headline:
        "Vivid storytelling and strong gestures—tighten filler pauses for polish.",
      overallScore: 84,
      notes: [
        {
          kind: "worked",
          quote: excerpt(firstWin?.transcript, 9),
          timestampSec: firstWin?.startSec ?? 0,
          point: "Immediate scene-setting hooked the room within the first six seconds.",
          howTo: "Hold half a second of silence right after this opening image so listeners picture it.",
        },
        {
          kind: "worked",
          quote: excerpt(midWin?.transcript, 9),
          timestampSec: midWin?.startSec ?? null,
          point: req.cameraOn
            ? "Physical gesturing and eye contact reinforced your key transition."
            : "Vocal clarity and pacing carried the middle transition cleanly.",
          howTo: req.cameraOn
            ? "Keep gestures chest-high and open whenever you introduce a turning point."
            : "Drop your pitch slightly on the turning-point phrase to signal importance.",
        },
        {
          kind: "try",
          quote: excerpt(fillerWin?.transcript, 8),
          timestampSec: fillerWin?.startSec ?? null,
          point:
            totalFillers > 0
              ? `Detected ${totalFillers} vocal fillers—mostly at sentence starts during transitions.`
              : "Watch pacing transitions so key lines get a deliberate breath before landing.",
          howTo: "Replace opening 'um/uh' sounds with a silent 1-second breath while holding eye contact.",
        },
        {
          kind: "close",
          quote: excerpt(lastWin?.transcript, 9),
          timestampSec: lastWin?.startSec ?? null,
          point: "Memorable closing arc that connected your story back to a clear takeaway.",
          howTo: "Pause two full beats after the final word and hold a calm smile before stepping off.",
        },
      ],
      grammarian: {
        bestPhrase: {
          quote: excerpt(lastWin?.transcript, 9),
          why: "Concise, rhythmic phrasing that lingers after the speech ends.",
        },
        slips:
          fillerWin && fillerWin.fillers.length > 0
            ? [
                {
                  quote: excerpt(fillerWin.transcript, 6),
                  fix: "Drop the hesitation word and start cleanly on the verb or subject.",
                },
              ]
            : [],
      },
      scorecard: AREAS.map((area, i) => ({
        area,
        score: i === 2 || i === 6 ? 4 : i === 4 && !req.cameraOn ? 4 : i % 2 === 0 ? 4 : 5,
        note:
          area === "Stage Presence & Body Language" && !req.cameraOn
            ? "Steady vocal presence and composed pacing throughout."
            : `Clear execution on ${area.toLowerCase()} with room to sharpen transitions.`,
      })),
      audienceVerdicts: [
        {
          personaId: "tan",
          verdict:
            "<throat-clearing> Clean structure and a sharp closing takeaway. <short pause> Trim the stray fillers at transitions and you're club-contest ready.",
        },
        {
          personaId: "mei",
          verdict:
            "<laugh> You actually kept me off my phone the whole time! Keep that expressive energy dialed up on the middle beat.",
        },
        {
          personaId: "rose",
          verdict:
            "<breath> Such warmth and honesty up there. You made every person in the room root for your story from start to finish.",
        },
      ],
      curveballFeedback: req.curveball
        ? `Handled the ${req.curveball.kind} twist smoothly without breaking narrative momentum.`
        : null,
      qnaFeedback: req.question
        ? "Addressed the listener's question directly and stayed composed under follow-up pressure."
        : null,
    };

    return postEvaluation(model, req, false);
  }

  async flawedSpeech(): Promise<FlawedSpeech> {
    return {
      ...DEMO_FLAWED_SPEECH,
      flaws: DEMO_FLAWED_SPEECH.flaws.map((f) => ({
        ...f,
        keywords: [...f.keywords],
      })),
      strengths: [...DEMO_FLAWED_SPEECH.strengths],
    };
  }

  async grade(req: GradeRequest): Promise<GradeResult> {
    const lower = req.evaluatorTranscript.toLowerCase();
    const flawMatches = req.speech.flaws.map((flaw) => {
      const hit = flaw.keywords.find((kw) => lower.includes(kw.toLowerCase()));
      return {
        flawId: flaw.id,
        caught: Boolean(hit),
        whatUserSaid: hit ? `Mentioned "${hit}"` : "",
      };
    });

    const caughtFlawIds = flawMatches.filter((m) => m.caught).map((m) => m.flawId);
    const openedWithCommend =
      /\b(great|loved|strong|good|liked|vivid|nice|opening|hook)\b/i.test(
        req.evaluatorTranscript.slice(0, 140)
      );
    const gaveHowTos =
      /\b(try|instead|replace|pause|cut|next time|could|should|recommend)\b/i.test(
        lower
      );
    const closedWithEncouragement =
      /\b(keep|great job|well done|looking forward|excited|encourage|awesome|overall)\b/i.test(
        req.evaluatorTranscript.slice(-140)
      );

    let strengthsNoticed = 0;
    if (/\b(coffee|monday|opening|hook|picture)\b/i.test(lower)) strengthsNoticed += 1;
    if (/\b(25|standup|example|story|experiment|team)\b/i.test(lower))
      strengthsNoticed += 1;

    return postGrade(
      {
        caughtFlawIds,
        flawMatches,
        openedWithCommend,
        gaveHowTos,
        closedWithEncouragement,
        strengthsNoticed,
        coachingSummary:
          caughtFlawIds.length >= 3
            ? "Sharp evaluator ears! You spotted most hidden flaws and framed actionable fixes."
            : "Good start—listen closely for unproved stats, tangents, and weak closings to catch all four flaws.",
      },
      req.speech
    );
  }

  async retake(req: RetakeRequest): Promise<RetakeModel> {
    return {
      betterVersion: `Pause for one calm breath, look straight at the front row, and say: "${req.quote.replace(/\b(um|uh|er|ah)\b,?\s*/gi, "").trim()}"—then bridge straight into your concrete example so the room feels the shift immediately.`,
      whatChanged:
        "Removed filler hesitation and added a deliberate pause before the key line.",
    };
  }

  async retakeCompare(req: RetakeCompareRequest): Promise<RetakeCompareModel> {
    const fillerDrop = req.original.fillers - req.retake.fillers;
    if (fillerDrop > 0) {
      return {
        verdict: `Cleaner delivery! You cut ${fillerDrop} filler${fillerDrop === 1 ? "" : "s"} and landed the retake with steadier pacing.`,
      };
    }
    return {
      verdict:
        "Steadier vocal control on the retake—add one deliberate 1.5s pause before the final phrase.",
    };
  }

  async audience(description: string): Promise<AudienceProfile> {
    const clean = description.trim();
    return {
      room: clean.slice(0, 120),
      personas: [
        {
          slot: "tan",
          name: "Director Victor",
          role: "Analytical Lead",
          wants: "Hard proof, crisp 1-2-3 structure, steady eye contact.",
          loses: "Hand-wavy claims, filler clusters, looking down at notes.",
          sheet: `Director Victor (slot "tan"), sharp analytical decision-maker for "${clean}". Demands evidence, crisp structure, and confident eye contact.`,
          voice: "Charon",
          colors: { top: "#2E3B6E", accent: "#E8B94F", hair: "#3B3F54" },
        },
        {
          slot: "mei",
          name: "Chloe",
          role: "Energy & Hook Judge",
          wants: "Vivid imagery, expressive gestures, snappy pacing.",
          loses: "Monotone delivery, frozen posture, long dead air.",
          sheet: `Chloe (slot "mei"), energetic creative observer for "${clean}". Rewards physical storytelling, wit, and vocal variety.`,
          voice: "Leda",
          colors: { top: "#236B6E", accent: "#5FD6B4", hair: "#1F2233" },
        },
        {
          slot: "rose",
          name: "Maya",
          role: "Empathy & Trust Judge",
          wants: "Authenticity, open posture, clear human stakes.",
          loses: "Crossed arms, cynical tone, rushing past emotional beats.",
          sheet: `Maya (slot "rose"), warm people-focused listener for "${clean}". Celebrates vulnerability, open posture, and human connection.`,
          voice: "Sulafat",
          colors: { top: "#8C3B63", accent: "#FF94B7", hair: "#5A465C" },
        },
      ],
    };
  }

  async tts(_req: TtsRequest): Promise<Buffer | null> {
    return null;
  }
}
