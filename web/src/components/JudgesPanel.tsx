import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PERSONAS, PERSONA_IDS } from "../../../shared/personas";
import type {
  AudienceProfile,
  Evaluation,
  PersonaId,
  VoiceName,
} from "../../../shared/schemas";
import { sfx } from "../lib/sfx";
import { speak, stopSpeaking, stripVocalTags } from "../lib/voice";
import { AudienceRow, type AudienceSeatState } from "./AudienceRow";
import type { Pose } from "./Persona";
import "./JudgesPanel.css";

export interface JudgesPanelProps {
  evaluation: Evaluation;
  audienceProfile?: AudienceProfile;
  finalAttention?: Record<PersonaId, number>;
  soundsEnabled?: boolean;
  onComplete: () => void;
}

interface ResolvedJudge {
  id: PersonaId;
  name: string;
  role: string;
  voice: VoiceName;
  style: string;
  fallbackPitch: number;
  fallbackRate: number;
  colors: { top: string; accent: string; hair: string };
  verdictRaw: string;
  verdictClean: string;
}

const MAX_PANEL_MS = 60_000;
const BETWEEN_JUDGES_PAUSE_MS = 400;
const SCORE_ANIM_MS = 1200;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scoreColorClass(score: number): string {
  if (score >= 75) return "judges-panel__dial--good";
  if (score >= 55) return "judges-panel__dial--mid";
  return "judges-panel__dial--low";
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function JudgesPanel({
  evaluation,
  audienceProfile,
  finalAttention,
  soundsEnabled = true,
  onComplete,
}: JudgesPanelProps) {
  const [phase, setPhase] = useState<"verdicts" | "score" | "exiting">("verdicts");
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [speakingPersonaId, setSpeakingPersonaId] = useState<PersonaId | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [displayedScore, setDisplayedScore] = useState<number>(0);

  const mutedRef = useRef<boolean>(false);
  const completedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const judges = useMemo<ResolvedJudge[]>(() => {
    return PERSONA_IDS.map((id) => {
      const base = PERSONAS[id];
      const custom = audienceProfile?.personas.find((p) => p.slot === id);
      const verdictObj = evaluation.audienceVerdicts.find((v) => v.personaId === id);
      const verdictRaw =
        verdictObj?.verdict?.trim() || "Thank you for stepping up to the podium.";
      return {
        id,
        name: custom?.name ?? base.name,
        role: custom?.role ?? base.role,
        voice: custom?.voice ?? base.voice,
        style: base.ttsStyle,
        fallbackPitch: base.fallbackPitch,
        fallbackRate: base.fallbackRate,
        colors: custom?.colors ?? base.colors,
        verdictRaw,
        verdictClean: stripVocalTags(verdictRaw) || verdictRaw,
      };
    });
  }, [audienceProfile, evaluation.audienceVerdicts]);

  const finishNow = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    stopSpeaking();
    onCompleteRef.current();
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      if (next) {
        stopSpeaking();
        setSpeakingPersonaId(null);
      }
      return next;
    });
  }, []);

  // Escape key skips to results
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finishNow();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finishNow]);

  // Orchestrate Tan -> Mei -> Rose -> Score count-up -> fade out
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const reduced = prefersReducedMotion();
    let rafId = 0;

    const maxCapTimer = window.setTimeout(() => {
      if (!signal.aborted) {
        finishNow();
      }
    }, MAX_PANEL_MS);

    const run = async () => {
      for (let i = 0; i < judges.length; i++) {
        if (signal.aborted) return;
        const judge = judges[i];
        setPhase("verdicts");
        setActiveIndex(i);

        if (!mutedRef.current) {
          const startedAt = performance.now();
          await speak(judge.verdictRaw, {
            voice: judge.voice,
            style: judge.style,
            fallbackPitch: judge.fallbackPitch,
            fallbackRate: judge.fallbackRate,
            signal,
            onStart: () => {
              if (!signal.aborted && !mutedRef.current) {
                setSpeakingPersonaId(judge.id);
              }
            },
            onEnd: () => {
              setSpeakingPersonaId(null);
            },
          });
          // If muted mid-verdict, give the viewer a brief beat to read the caption before advancing
          if (!signal.aborted && mutedRef.current) {
            const elapsed = performance.now() - startedAt;
            const remaining = Math.max(0, (reduced ? 700 : 1400) - elapsed);
            if (remaining > 0) {
              await delay(remaining, signal);
            }
          }
        } else {
          await delay(reduced ? 900 : 2100, signal);
        }

        if (signal.aborted) return;
        setSpeakingPersonaId(null);
        await delay(BETWEEN_JUDGES_PAUSE_MS, signal);
      }

      if (signal.aborted) return;
      setPhase("score");

      const targetScore = Math.max(0, Math.min(100, Math.round(evaluation.overallScore)));
      if (targetScore >= 70 && soundsEnabled && !mutedRef.current) {
        sfx.playApplause(1.5);
      }

      if (reduced || targetScore === 0) {
        setDisplayedScore(targetScore);
      } else {
        await new Promise<void>((resolve) => {
          const start = performance.now();
          const step = (now: number) => {
            if (signal.aborted) {
              resolve();
              return;
            }
            const progress = Math.min(1, (now - start) / SCORE_ANIM_MS);
            const eased = 1 - Math.pow(1 - progress, 3);
            setDisplayedScore(Math.round(eased * targetScore));
            if (progress < 1) {
              rafId = window.requestAnimationFrame(step);
            } else {
              resolve();
            }
          };
          rafId = window.requestAnimationFrame(step);
        });
      }

      if (signal.aborted) return;
      await delay(reduced ? 500 : 900, signal);
      if (signal.aborted) return;

      setPhase("exiting");
      await delay(reduced ? 50 : 340, signal);
      if (!signal.aborted) {
        finishNow();
      }
    };

    void run();

    return () => {
      controller.abort();
      window.clearTimeout(maxCapTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      stopSpeaking();
    };
  }, [evaluation.overallScore, finishNow, judges, soundsEnabled]);

  const activeJudge = judges[activeIndex] ?? judges[0];
  const spotlightPersonaId: PersonaId | null =
    phase === "verdicts" ? activeJudge.id : null;

  const seats = useMemo<AudienceSeatState[]>(() => {
    const targetScore = evaluation.overallScore;
    return judges.map((judge) => {
      const isSpotlight = spotlightPersonaId === judge.id;
      const isSpeaking = speakingPersonaId === judge.id;
      let pose: Pose = "idle";
      if (phase === "score" || phase === "exiting") {
        pose = targetScore >= 70 ? "clap" : "nod";
      } else if (isSpotlight) {
        pose = isSpeaking ? "lean" : "nod";
      }

      return {
        personaId: judge.id,
        name: judge.name,
        role: judge.role,
        attention: finalAttention?.[judge.id] ?? 68,
        mood: targetScore >= 70 ? "impressed" : "engaged",
        pose,
        speaking: isSpeaking,
        colorOverrides: judge.colors,
      };
    });
  }, [evaluation.overallScore, finalAttention, judges, phase, speakingPersonaId, spotlightPersonaId]);

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference * (1 - Math.max(0, Math.min(100, displayedScore)) / 100);

  return (
    <div
      className={`judges-panel${phase === "exiting" ? " judges-panel--exiting" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Judges panel verdicts"
    >
      <div className="judges-panel__spotlight" aria-hidden="true" />

      <div className="judges-panel__inner">
        <header className="judges-panel__header">
          <div className="judges-panel__eyebrow">
            <span className="judges-panel__dot" aria-hidden="true" />
            <span>Judges&apos; Panel</span>
          </div>
          <div className="judges-panel__controls">
            <button
              type="button"
              className="judges-panel__btn judges-panel__btn--ghost"
              onClick={toggleMute}
              aria-pressed={muted}
            >
              {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              className="judges-panel__btn judges-panel__btn--primary"
              onClick={finishNow}
            >
              Skip to my results
            </button>
          </div>
        </header>

        <div className="judges-panel__stage">
          <AudienceRow
            seats={seats}
            spotlightPersonaId={spotlightPersonaId}
            dimOthers={true}
            className="judges-panel__row"
          />
        </div>

        <div className="judges-panel__caption-area">
          {phase === "verdicts" ? (
            <div
              key={activeJudge.id}
              className="judges-panel__caption-card"
              aria-live="polite"
            >
              <div className="judges-panel__speaker-meta">
                <span
                  className="judges-panel__speaker-badge"
                  data-persona={activeJudge.id}
                >
                  {activeJudge.name}
                </span>
                <span className="judges-panel__step">
                  {activeIndex + 1} / {judges.length}
                </span>
              </div>
              <p className="judges-panel__verdict">
                &ldquo;{activeJudge.verdictClean}&rdquo;
              </p>
            </div>
          ) : (
            <div className="judges-panel__score-reveal" aria-live="polite">
              <div className={`judges-panel__dial ${scoreColorClass(displayedScore)}`}>
                <svg viewBox="0 0 112 112" aria-hidden="true">
                  <circle
                    className="judges-panel__dial-track"
                    cx="56"
                    cy="56"
                    r={ringRadius}
                  />
                  <circle
                    className="judges-panel__dial-progress"
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="judges-panel__dial-value">
                  <span className="judges-panel__dial-number">{displayedScore}</span>
                  <span className="judges-panel__dial-label">/ 100</span>
                </div>
              </div>
              <p className="judges-panel__headline">{evaluation.headline}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default JudgesPanel;
