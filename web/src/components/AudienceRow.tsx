import type { CSSProperties } from "react";
import type { BodyAct, Mood, PersonaId } from "../../../shared/schemas";
import { Persona, type PersonaColorOverrides, type Pose } from "./Persona";
import "./AudienceRow.css";

export interface AudienceSeatState {
  personaId: PersonaId;
  name?: string;
  role?: string;
  attention: number;
  mood: Mood;
  pose: Pose;
  bubble?: string;
  bubbleKey?: string | number;
  bodyAct?: BodyAct;
  speaking?: boolean;
  colorOverrides?: PersonaColorOverrides;
}

export interface AudienceRowProps {
  seats: AudienceSeatState[];
  spotlightPersonaId?: PersonaId | null;
  dimOthers?: boolean;
  compact?: boolean;
  onSeatClick?: (personaId: PersonaId) => void;
  className?: string;
}

const LINE_COLORS: Record<PersonaId, string> = {
  tan: "#8DB4FF",
  mei: "#5FD6B4",
  rose: "#FF94B7",
};

const DEFAULT_META: Record<PersonaId, { name: string; role: string }> = {
  tan: { name: "Mr Tan", role: "Senior Evaluator" },
  mei: { name: "Mei", role: "Restless Creative" },
  rose: { name: "Auntie Rose", role: "Warm Mentor" },
};

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Lesson 8: trim stage bubbles to at most 5 glanceable words. */
function trimStageBubble(raw?: string): string {
  if (!raw) return "";
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  const words = cleaned.split(" ");
  if (words.length <= 5) return cleaned;
  return `${words.slice(0, 5).join(" ")}…`;
}

function BubbleBadgeIcon({ mood, bodyAct }: { mood: Mood; bodyAct?: BodyAct }) {
  // Prioritize active webcam body-act cues when present
  if (bodyAct && bodyAct !== "none") {
    switch (bodyAct) {
      case "open_arms":
      case "dramatic_act_out":
        return (
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M2 8h12M5 5L2 8l3 3M11 5l3 3-3 3"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        );
      case "finger_count":
        return (
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M5 13V4M8 13V2.5M11 13V5"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        );
      case "lean_in":
        return (
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="5" stroke="currentColor" strokeWidth="1.7" />
            <circle cx="8" cy="8" r="1.8" fill="currentColor" />
          </svg>
        );
      case "reading_notes":
      case "off_frame":
      case "crossed_arms":
      case "touching_face":
        return (
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M8 3.5v5M8 11.8h.01"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        );
      case "nod_emphasis":
      default:
        return (
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3.5 8.5l3 3 6-6.5"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        );
    }
  }

  // Fallback to mood badge icon
  switch (mood) {
    case "impressed":
    case "engaged":
      return (
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M8 2l1.6 3.7L13.5 6l-3 2.6.9 3.9L8 10.4 4.6 12.5l.9-3.9-3-2.6 3.9-.3L8 2z"
            fill="currentColor"
          />
        </svg>
      );
    case "amused":
      return (
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M5.5 9.2Q8 11.5 10.5 9.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case "confused":
      return (
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6.2 6a2 2 0 113.5 1.3c-.7.7-1.7 1.1-1.7 2.2M8 12.3h.01"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case "sceptical":
    case "bored":
    case "distracted":
      return (
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 9.5h8"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
    case "neutral":
    default:
      return (
        <svg
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="3" fill="currentColor" />
        </svg>
      );
  }
}

export function AudienceRow({
  seats,
  spotlightPersonaId = null,
  dimOthers = true,
  compact = false,
  onSeatClick,
  className,
}: AudienceRowProps) {
  const hasSpotlight = spotlightPersonaId !== null;

  return (
    <section
      className={`audience-row${compact ? " audience-row--compact" : ""}${
        className ? ` ${className}` : ""
      }`}
      aria-label="Audience front row"
    >
      {/* Faint back-row silhouettes for theatre depth */}
      <div className="audience-row__backdrop" aria-hidden="true">
        <svg
          className="audience-row__silhouettes"
          viewBox="0 0 600 180"
          preserveAspectRatio="none"
        >
          {[55, 160, 265, 345, 450, 545].map((cx, index) => (
            <g
              key={cx}
              fill={index % 2 === 0 ? "#12162E" : "#151A36"}
              opacity={index % 2 === 0 ? 0.85 : 0.65}
            >
              <circle cx={cx} cy={52 + (index % 3) * 5} r="20" />
              <path
                d={`M${cx - 38} 180 C${cx - 36} 112 ${cx - 22} 84 ${cx} 84 C${
                  cx + 22
                } 84 ${cx + 36} 112 ${cx + 38} 180 Z`}
              />
            </g>
          ))}
        </svg>
      </div>

      <div className="audience-row__grid">
        {seats.map((seat) => {
          const defaults = DEFAULT_META[seat.personaId];
          const displayName = seat.name ?? defaults.name;
          const displayRole = seat.role ?? defaults.role;
          const lineColor = LINE_COLORS[seat.personaId];
          const attentionPct = clampPercent(seat.attention);
          const bubbleText = trimStageBubble(seat.bubble);
          const isSpotlight =
            hasSpotlight && spotlightPersonaId === seat.personaId;
          const isDimmed =
            hasSpotlight && dimOthers && spotlightPersonaId !== seat.personaId;

          const seatStyle = {
            "--seat-color": lineColor,
          } as CSSProperties;

          const interactiveProps = onSeatClick
            ? {
                role: "button" as const,
                tabIndex: 0,
                onClick: () => onSeatClick(seat.personaId),
                onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSeatClick(seat.personaId);
                  }
                },
              }
            : {};

          return (
            <div
              key={seat.personaId}
              className={`audience-seat${
                isSpotlight ? " audience-seat--spotlight" : ""
              }${isDimmed ? " audience-seat--dimmed" : ""}${
                onSeatClick ? " audience-seat--clickable" : ""
              }`}
              style={seatStyle}
              data-persona={seat.personaId}
              data-pose={seat.pose}
              data-mood={seat.mood}
              {...interactiveProps}
            >
              <div className="audience-seat__bubble-slot">
                {bubbleText ? (
                  <div
                    key={seat.bubbleKey ?? bubbleText}
                    className="audience-bubble"
                    role="status"
                    aria-live="polite"
                  >
                    <span
                      className="audience-bubble__badge"
                      title={
                        seat.bodyAct && seat.bodyAct !== "none"
                          ? seat.bodyAct.replace(/_/g, " ")
                          : seat.mood
                      }
                    >
                      <BubbleBadgeIcon
                        mood={seat.mood}
                        bodyAct={seat.bodyAct}
                      />
                    </span>
                    <span className="audience-bubble__text">{bubbleText}</span>
                  </div>
                ) : null}
              </div>

              <div className="audience-seat__figure">
                <Persona
                  personaId={seat.personaId}
                  pose={seat.pose}
                  speaking={seat.speaking}
                  colorOverrides={seat.colorOverrides}
                  title={displayName}
                />
              </div>

              <div className="audience-seat__meta">
                <p className="audience-seat__name">{displayName}</p>
                <p className="audience-seat__role">{displayRole}</p>
                <div
                  className="audience-seat__meter"
                  role="progressbar"
                  aria-label={`${displayName} attention`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={attentionPct}
                >
                  <div
                    className="audience-seat__meter-fill"
                    style={{ width: `${attentionPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default AudienceRow;
