import { useEffect, useState } from "react";
import { PERSONAS } from "../../../shared/personas";
import { SCENARIO_LIST } from "../../../shared/scenarios";
import type { ScenarioId } from "../../../shared/schemas";
import { Persona, type Pose } from "../components/Persona";
import { ScenarioIcon } from "../components/ScenarioIcon";
import "./LandingPage.css";

export interface LandingPageProps {
  healthMode: "gemini" | "demo";
  healthLoading: boolean;
  onEnter: (scenarioId?: ScenarioId) => void;
}

const PREVIEW_MOMENTS: Array<{
  label: string;
  tan: { pose: Pose; bubble: string };
  mei: { pose: Pose; bubble: string };
  rose: { pose: Pose; bubble: string };
}> = [
  {
    label: "You land a clear 1-2-3 structure with open hands",
    tan: { pose: "nod", bubble: "Clean 1-2-3!" },
    mei: { pose: "lean", bubble: "Love that gesture!" },
    rose: { pose: "lean", bubble: "Felt that!" },
  },
  {
    label: "You drop a self-deprecating punchline",
    tan: { pose: "lean", bubble: "Okay, fair point." },
    mei: { pose: "laugh", bubble: "Haha, so true!" },
    rose: { pose: "laugh", bubble: "What a line!" },
  },
  {
    label: "You pause for 6 seconds and look down at notes",
    tan: { pose: "frown", bubble: "Eyes up here." },
    mei: { pose: "phone", bubble: "Is that the end?" },
    rose: { pose: "idle", bubble: "Breathe—you got this." },
  },
];

function PodiumEmblem() {
  return (
    <svg
      className="landing-brand__logo"
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <path d="M24 3 L41 36 L7 36 Z" fill="url(#landing-beam)" opacity="0.7" />
      <circle cx="24" cy="6" r="3.5" fill="#F5C451" />
      <path
        d="M20 20 C20 15 24 14 25 16"
        stroke="#F3F5FF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="25.5" cy="16.5" r="2.2" fill="#5FD6B4" />
      <path
        d="M11 22 L37 22 L34 27 L14 27 Z"
        fill="#2E3B6E"
        stroke="#F5C451"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M20 27 L28 27 L30 41 L18 41 Z"
        fill="#1E2344"
        stroke="#8DB4FF"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <rect x="13" y="40" width="22" height="4" rx="2" fill="#F5C451" />
      <defs>
        <linearGradient
          id="landing-beam"
          x1="24"
          y1="5"
          x2="24"
          y2="38"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#F5C451" stopOpacity="0.65" />
          <stop offset="1" stopColor="#F5C451" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function LandingPage({
  healthMode,
  healthLoading,
  onEnter,
}: LandingPageProps) {
  const [momentIdx, setMomentIdx] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const id = window.setInterval(() => {
      setMomentIdx((prev) => (prev + 1) % PREVIEW_MOMENTS.length);
    }, 4200);
    return () => window.clearInterval(id);
  }, []);

  const moment = PREVIEW_MOMENTS[momentIdx];
  const healthLabel = healthLoading
    ? "Connecting…"
    : healthMode === "gemini"
    ? "Gemini Live Ready"
    : "Demo Mode Ready";

  return (
    <div className="landing-page">
      <div className="landing-spotlight" aria-hidden="true" />

      <header className="landing-nav">
        <div className="landing-brand">
          <PodiumEmblem />
          <span className="landing-brand__name">Podium</span>
        </div>

        <div className="landing-nav__right">
          <span
            className={`landing-status landing-status--${
              healthLoading ? "loading" : healthMode
            }`}
            data-testid="health-chip"
          >
            <span className="landing-status__dot" aria-hidden="true" />
            {healthLabel}
          </span>
          <button
            type="button"
            className="landing-nav__cta"
            onClick={() => onEnter()}
          >
            Enter Studio →
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-hero__copy">
            <span className="landing-eyebrow">
              Multimodal Voice + Webcam Stage Studio
            </span>
            <h1 className="landing-title">
              Rehearse in front of a room that{" "}
              <span className="landing-title__accent">actually reacts.</span>
            </h1>
            <p className="landing-lead">
              Perform pitches, speeches, interviews, and toasts in front of
              three expressive listeners who hear your pace and fillers, watch
              your webcam body language, and deliver a grounded Toastmasters
              evaluation report.
            </p>

            <div className="landing-actions">
              <button
                type="button"
                className="landing-btn landing-btn--primary"
                onClick={() => onEnter()}
              >
                Enter Podium Studio
                <span aria-hidden="true">→</span>
              </button>
              <button
                type="button"
                className="landing-btn landing-btn--ghost"
                onClick={() => onEnter("hackathon")}
              >
                Try Hackathon Pitch
              </button>
            </div>

            <div className="landing-highlights">
              <span>Live filler &amp; pace meters</span>
              <span>3-frame webcam body acting</span>
              <span>Toastmasters CRC report</span>
            </div>
          </div>

          <div
            className="landing-stage-card"
            aria-label="Live audience preview"
          >
            <div className="landing-stage-card__bar">
              <span className="landing-stage-card__live">
                <span className="landing-stage-card__pulse" />
                Live Front Row Preview
              </span>
              <div className="landing-stage-card__dots">
                {PREVIEW_MOMENTS.map((m, i) => (
                  <button
                    key={m.label}
                    type="button"
                    className={`landing-dot${
                      i === momentIdx ? " landing-dot--active" : ""
                    }`}
                    aria-label={`Preview moment ${i + 1}: ${m.label}`}
                    onClick={() => setMomentIdx(i)}
                  />
                ))}
              </div>
            </div>

            <div className="landing-stage-card__seats">
              {(["tan", "mei", "rose"] as const).map((id) => {
                const p = PERSONAS[id];
                const state = moment[id];
                return (
                  <div key={id} className="landing-seat">
                    <div className="landing-seat__bubble">{state.bubble}</div>
                    <Persona
                      personaId={id}
                      pose={state.pose}
                      title={p.name}
                      className="landing-seat__svg"
                    />
                    <span className="landing-seat__name">{p.name}</span>
                  </div>
                );
              })}
            </div>

            <p className="landing-stage-card__caption">{moment.label}</p>
          </div>
        </section>

        <section className="landing-features" aria-label="Key capabilities">
          <article className="landing-feature">
            <span className="landing-feature__num">01</span>
            <h2>Voice &amp; Body Language</h2>
            <p>
              Tracks vocal variety, pauses, and expanded filler words in real
              time while reading your webcam gestures, eye contact, and lean-in
              energy.
            </p>
          </article>

          <article className="landing-feature">
            <span className="landing-feature__num">02</span>
            <h2>8 Stages + Custom Rooms</h2>
            <p>
              Switch between Toastmasters Club, Seed VCs, Hackathon Judges,
              C-Suite Boardrooms, or generate any custom audience with Gemini
              3.8 character voices.
            </p>
          </article>

          <article className="landing-feature">
            <span className="landing-feature__num">03</span>
            <h2>Toastmasters Report &amp; Replay</h2>
            <p>
              Finish with a Commend · Recommend · Challenge written report,
              verified quote jump-chips, and multi-moment video replay with Take
              Two practice.
            </p>
          </article>
        </section>

        <section className="landing-rooms" aria-label="Jump straight into a room">
          <div className="landing-rooms__head">
            <h2>Jump straight into a stage</h2>
            <button
              type="button"
              className="landing-rooms__all"
              onClick={() => onEnter()}
            >
              Customize all settings →
            </button>
          </div>
          <div className="landing-rooms__grid">
            {SCENARIO_LIST.map((room) => {
              const [shortTitle] = room.name.split(" — ");
              return (
                <button
                  key={room.id}
                  type="button"
                  className="landing-room-pill"
                  onClick={() => onEnter(room.id)}
                >
                  <ScenarioIcon
                    scenarioId={room.id}
                    className="landing-room-pill__icon"
                  />
                  <span className="landing-room-pill__name">
                    {shortTitle || room.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
