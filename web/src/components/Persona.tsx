import { useEffect, useState } from "react";
import type { PersonaId } from "../../../shared/schemas";
import "./Persona.css";

export const POSES = [
  "idle",
  "lean",
  "laugh",
  "frown",
  "puzzled",
  "slump",
  "phone",
  "clap",
  "hand",
  "nod",
] as const;

export type Pose = (typeof POSES)[number];

export interface PersonaColorOverrides {
  top?: string;
  accent?: string;
  hair?: string;
}

export interface PersonaProps {
  personaId: PersonaId;
  pose?: Pose;
  speaking?: boolean;
  colorOverrides?: PersonaColorOverrides;
  className?: string;
  title?: string;
}

interface PersonaPalette {
  skin: string;
  skinShadow: string;
  blush: string;
  top: string;
  accent: string;
  hair: string;
  lineColor: string;
  defaultTitle: string;
}

const INK = "#1C1F3A";

const DEFAULT_PALETTES: Record<PersonaId, PersonaPalette> = {
  tan: {
    skin: "#E9C39E",
    skinShadow: "#D5A880",
    blush: "#E29B84",
    top: "#2E3B6E",
    accent: "#E8B94F",
    hair: "#3B3F54",
    lineColor: "#8DB4FF",
    defaultTitle: "Mr Tan",
  },
  mei: {
    skin: "#F4CEAC",
    skinShadow: "#E0B28B",
    blush: "#F09CA8",
    top: "#236B6E",
    accent: "#5FD6B4",
    hair: "#1F2233",
    lineColor: "#5FD6B4",
    defaultTitle: "Mei",
  },
  rose: {
    skin: "#DFA984",
    skinShadow: "#C88E68",
    blush: "#E88FA0",
    top: "#8C3B63",
    accent: "#FF94B7",
    hair: "#5A465C",
    lineColor: "#FF94B7",
    defaultTitle: "Auntie Rose",
  },
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);

    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

function getPoseTransforms(pose: Pose): {
  torso: string;
  head: string;
} {
  switch (pose) {
    case "lean":
      return {
        torso: "translate(0px, -6px) scale(1.045)",
        head: "translate(0px, -4px) scale(1.03)",
      };
    case "laugh":
      return {
        torso: "translate(0px, -2px)",
        head: "translate(0px, -3px) rotate(-2deg)",
      };
    case "frown":
      return {
        torso: "translate(0px, 2px)",
        head: "translate(0px, 2px) rotate(-1.5deg)",
      };
    case "puzzled":
      return {
        torso: "translate(0px, 0px)",
        head: "translate(2px, -1px) rotate(7deg)",
      };
    case "slump":
      return {
        torso: "translate(0px, 10px) scaleY(0.96)",
        head: "translate(2px, 8px) rotate(-5deg)",
      };
    case "phone":
      return {
        torso: "translate(0px, 4px)",
        head: "translate(0px, 7px) rotate(8deg)",
      };
    case "clap":
      return {
        torso: "translate(0px, -3px) scale(1.02)",
        head: "translate(0px, -2px)",
      };
    case "hand":
      return {
        torso: "translate(-3px, -2px)",
        head: "translate(-2px, -2px) rotate(-2deg)",
      };
    case "nod":
      return {
        torso: "translate(0px, -1px)",
        head: "translate(0px, 1px)",
      };
    case "idle":
    default:
      return {
        torso: "translate(0px, 0px)",
        head: "translate(0px, 0px)",
      };
  }
}

export function Persona({
  personaId,
  pose = "idle",
  speaking = false,
  colorOverrides,
  className,
  title,
}: PersonaProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [mouthOpen, setMouthOpen] = useState(false);

  useEffect(() => {
    if (!speaking) {
      setMouthOpen(false);
      return;
    }
    if (reducedMotion) {
      setMouthOpen(true);
      return;
    }
    setMouthOpen(true);
    const id = window.setInterval(() => {
      setMouthOpen((prev) => !prev);
    }, 180);
    return () => window.clearInterval(id);
  }, [speaking, reducedMotion]);

  const base = DEFAULT_PALETTES[personaId];
  const colors = {
    ...base,
    top: colorOverrides?.top ?? base.top,
    accent: colorOverrides?.accent ?? base.accent,
    hair: colorOverrides?.hair ?? base.hair,
  };

  const transforms = getPoseTransforms(pose);
  const label = title ?? base.defaultTitle;
  const isPhone = pose === "phone";
  const isClap = pose === "clap";
  const isHand = pose === "hand";
  const isLaugh = pose === "laugh";
  const isFrown = pose === "frown";
  const isPuzzled = pose === "puzzled";
  const isSlump = pose === "slump";
  const isLean = pose === "lean";

  const renderEyes = () => {
    if (isLaugh) {
      return (
        <g stroke={INK} strokeWidth="3.2" strokeLinecap="round" fill="none">
          <path d="M77 95 Q84 87 91 95" />
          <path d="M109 95 Q116 87 123 95" />
        </g>
      );
    }

    if (isPhone) {
      return (
        <g stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
          <path d="M77 95 Q84 101 91 95" />
          <path d="M109 95 Q116 101 123 95" />
        </g>
      );
    }

    if (isSlump) {
      return (
        <g>
          <ellipse cx="84" cy="96" rx="4.2" ry="2.2" fill={INK} />
          <ellipse cx="116" cy="96" rx="4.2" ry="2.2" fill={INK} />
          <path
            d="M76 92 L92 94 M108 94 L124 92"
            stroke={INK}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </g>
      );
    }

    const pupilShiftY = isLean ? -0.6 : 0;
    const pupilRadius = isLean ? 4.3 : 3.8;

    return (
      <g className="podium-persona__blink">
        <circle cx="84" cy={94 + pupilShiftY} r={pupilRadius} fill={INK} />
        <circle cx="116" cy={94 + pupilShiftY} r={pupilRadius} fill={INK} />
        <circle cx="85.4" cy={92.5 + pupilShiftY} r="1.3" fill="#FFFFFF" />
        <circle cx="117.4" cy={92.5 + pupilShiftY} r="1.3" fill="#FFFFFF" />
      </g>
    );
  };

  const renderBrows = () => {
    if (isFrown) {
      return (
        <g stroke={INK} strokeWidth="3.2" strokeLinecap="round" fill="none">
          <path d="M75 82 L92 87" />
          <path d="M125 82 L108 87" />
        </g>
      );
    }
    if (isPuzzled) {
      return (
        <g stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
          <path d="M75 85 Q84 82 92 85" />
          <path d="M108 82 Q117 75 126 81" />
        </g>
      );
    }
    if (isLaugh || isLean || isClap) {
      return (
        <g stroke={INK} strokeWidth="2.8" strokeLinecap="round" fill="none">
          <path d="M75 82 Q84 77 92 81" />
          <path d="M108 81 Q116 77 125 82" />
        </g>
      );
    }
    if (isSlump || isPhone) {
      return (
        <g stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none">
          <path d="M76 85 Q84 86 92 85" />
          <path d="M108 85 Q116 86 124 85" />
        </g>
      );
    }
    return (
      <g stroke={INK} strokeWidth="2.8" strokeLinecap="round" fill="none">
        <path d="M76 84 Q84 81 92 83" />
        <path d="M108 83 Q116 81 124 84" />
      </g>
    );
  };

  const renderMouth = () => {
    if (speaking && mouthOpen) {
      return (
        <g>
          <path
            d="M89 113 Q100 125 111 113 Q100 110 89 113 Z"
            fill={INK}
          />
          <path
            d="M94 118 Q100 121 106 118"
            stroke="#FF9AA8"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      );
    }

    if (isLaugh) {
      return (
        <g>
          <path
            d="M86 111 Q100 127 114 111 Z"
            fill={INK}
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M91 113 L109 113"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </g>
      );
    }

    if (isFrown) {
      return (
        <path
          d="M90 118 Q100 111 110 118"
          stroke={INK}
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    if (isPuzzled) {
      return (
        <path
          d="M92 116 Q100 114 109 112"
          stroke={INK}
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    if (isSlump || isPhone) {
      return (
        <path
          d="M92 116 L108 115"
          stroke={INK}
          strokeWidth="2.8"
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    if (isClap || isLean || pose === "nod") {
      return (
        <path
          d="M88 112 Q100 122 112 112"
          stroke={INK}
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    if (isHand) {
      return (
        <ellipse
          cx="100"
          cy="115"
          rx="5.5"
          ry="4.2"
          fill={INK}
        />
      );
    }

    // Idle smile (slightly dryer for Tan, warmer for Rose)
    if (personaId === "tan") {
      return (
        <path
          d="M91 115 Q100 118 109 114"
          stroke={INK}
          strokeWidth="2.8"
          strokeLinecap="round"
          fill="none"
        />
      );
    }
    return (
      <path
        d="M90 113 Q100 120 110 113"
        stroke={INK}
        strokeWidth="2.9"
        strokeLinecap="round"
        fill="none"
      />
    );
  };

  return (
    <svg
      viewBox="0 0 200 240"
      className={`podium-persona${className ? ` ${className}` : ""}`}
      data-persona={personaId}
      data-pose={pose}
      role="img"
      aria-label={`${label} (${pose})`}
    >
      <title>{label}</title>

      {/* Theatre seat back silhouette */}
      <rect
        x="22"
        y="124"
        width="156"
        height="112"
        rx="26"
        fill="#1B2040"
        stroke="#2B325E"
        strokeWidth="2.5"
      />

      <g className="podium-persona__breath">
        {/* Raised hand behind/side of torso for Q&A */}
        <g
          className="podium-persona__hand-group"
          style={{
            opacity: isHand ? 1 : 0,
            transform: isHand ? "translate(0px, 0px)" : "translate(0px, 34px)",
          }}
        >
          <g className="podium-persona__hand-anim">
            {/* Arm sleeve */}
            <path
              d="M148 168 L168 92"
              stroke={colors.top}
              strokeWidth="20"
              strokeLinecap="round"
            />
            <path
              d="M148 168 L168 92"
              stroke={INK}
              strokeWidth="2.5"
              strokeLinecap="round"
              opacity="0.35"
            />
            {/* Raised open palm */}
            <g transform="translate(168, 74)">
              <rect
                x="-11"
                y="-6"
                width="22"
                height="24"
                rx="9"
                fill={colors.skin}
                stroke={INK}
                strokeWidth="2.4"
              />
              <path
                d="M-8 -4 L-8 -16 M-2 -6 L-2 -19 M4 -6 L4 -18 M9 -3 L9 -13"
                stroke={colors.skin}
                strokeWidth="4.6"
                strokeLinecap="round"
              />
              <path
                d="M-8 -4 L-8 -16 M-2 -6 L-2 -19 M4 -6 L4 -18 M9 -3 L9 -13"
                stroke={INK}
                strokeWidth="2"
                strokeLinecap="round"
              />
            </g>
          </g>
        </g>

        {/* Torso & Clothing */}
        <g
          className="podium-persona__torso"
          style={{ transform: transforms.torso }}
        >
          {/* Neck */}
          <rect
            x="87"
            y="124"
            width="26"
            height="28"
            rx="10"
            fill={colors.skinShadow}
            stroke={INK}
            strokeWidth="2.4"
          />

          {/* Persona-specific outfit */}
          {personaId === "tan" && (
            <g>
              {/* Navy blazer shoulders */}
              <path
                d="M34 238 C36 176 56 150 100 150 C144 150 164 176 166 238 Z"
                fill={colors.top}
                stroke={INK}
                strokeWidth="3"
                strokeLinejoin="round"
              />
              {/* Crisp white shirt V */}
              <polygon
                points="82,150 118,150 100,206"
                fill="#F5F7FF"
                stroke={INK}
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              {/* Shirt collar flaps */}
              <polygon
                points="82,147 100,164 76,168"
                fill="#FFFFFF"
                stroke={INK}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <polygon
                points="118,147 100,164 124,168"
                fill="#FFFFFF"
                stroke={INK}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              {/* Gold tie */}
              <polygon
                points="94,162 106,162 103,173 97,173"
                fill={colors.accent}
                stroke={INK}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <polygon
                points="97,173 103,173 108,214 100,224 92,214"
                fill={colors.accent}
                stroke={INK}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              {/* Blazer lapels */}
              <path
                d="M78 152 L66 184 L84 196 L97 224"
                fill="none"
                stroke={INK}
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              <path
                d="M122 152 L134 184 L116 196 L103 224"
                fill="none"
                stroke={INK}
                strokeWidth="2.6"
                strokeLinejoin="round"
              />
              {/* Pocket square */}
              <polygon
                points="126,192 142,192 138,184 130,187"
                fill={colors.accent}
                stroke={INK}
                strokeWidth="1.8"
              />
            </g>
          )}

          {personaId === "mei" && (
            <g>
              {/* Streetwear jacket */}
              <path
                d="M36 238 C39 178 58 152 100 152 C142 152 161 178 164 238 Z"
                fill={colors.top}
                stroke={INK}
                strokeWidth="3"
                strokeLinejoin="round"
              />
              {/* Inner crew tee */}
              <path
                d="M78 152 Q100 172 122 152 L120 238 L80 238 Z"
                fill="#EEF2FF"
                stroke={INK}
                strokeWidth="2.4"
              />
              {/* Jacket zip trim */}
              <path
                d="M80 154 L78 238 M120 154 L122 238"
                stroke={INK}
                strokeWidth="2.6"
              />
              {/* Lanyard strap & badge */}
              <path
                d="M82 152 L100 202 L118 152"
                fill="none"
                stroke={colors.accent}
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M82 152 L100 202 L118 152"
                fill="none"
                stroke={INK}
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.45"
              />
              <rect
                x="90"
                y="200"
                width="20"
                height="24"
                rx="4"
                fill="#FFFFFF"
                stroke={INK}
                strokeWidth="2.2"
              />
              <rect
                x="94"
                y="205"
                width="12"
                height="5"
                rx="2"
                fill={colors.accent}
              />
              <line
                x1="94"
                y1="215"
                x2="106"
                y2="215"
                stroke={INK}
                strokeWidth="2"
                strokeLinecap="round"
              />
            </g>
          )}

          {personaId === "rose" && (
            <g>
              {/* Warm berry cardigan */}
              <path
                d="M34 238 C38 176 57 151 100 151 C143 151 162 176 166 238 Z"
                fill={colors.top}
                stroke={INK}
                strokeWidth="3"
                strokeLinejoin="round"
              />
              {/* Soft inner blouse */}
              <path
                d="M82 151 Q100 176 118 151 L108 190 L92 190 Z"
                fill="#FFF4F7"
                stroke={INK}
                strokeWidth="2.2"
              />
              {/* Cardigan placket trim */}
              <path
                d="M82 152 L100 190 L100 238 M118 152 L100 190"
                fill="none"
                stroke={colors.accent}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M82 152 L100 190 L100 238 M118 152 L100 190"
                fill="none"
                stroke={INK}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Cardigan buttons */}
              <circle
                cx="100"
                cy="198"
                r="3.4"
                fill="#FFF8EE"
                stroke={INK}
                strokeWidth="1.8"
              />
              <circle
                cx="100"
                cy="214"
                r="3.4"
                fill="#FFF8EE"
                stroke={INK}
                strokeWidth="1.8"
              />
              <circle
                cx="100"
                cy="230"
                r="3.4"
                fill="#FFF8EE"
                stroke={INK}
                strokeWidth="1.8"
              />
            </g>
          )}
        </g>

        {/* Head & Facial Features */}
        <g
          className="podium-persona__head"
          style={{ transform: transforms.head }}
        >
          <g className="podium-persona__head-anim">
            {/* Back hair layers */}
            {personaId === "mei" && (
              <path
                d="M54 92 C52 50 72 34 100 34 C128 34 148 50 146 92 L150 132 C140 138 130 138 124 132 L76 132 C70 138 60 138 50 132 Z"
                fill={colors.hair}
                stroke={INK}
                strokeWidth="3"
                strokeLinejoin="round"
              />
            )}

            {personaId === "rose" && (
              <g>
                {/* Neat top bun */}
                <circle
                  cx="100"
                  cy="31"
                  r="19"
                  fill={colors.hair}
                  stroke={INK}
                  strokeWidth="3"
                />
                <path
                  d="M89 27 Q100 20 111 27"
                  stroke="#9C879E"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Back hair fullness */}
                <ellipse
                  cx="100"
                  cy="84"
                  rx="45"
                  ry="44"
                  fill={colors.hair}
                  stroke={INK}
                  strokeWidth="3"
                />
              </g>
            )}

            {/* Ears */}
            <circle
              cx="60"
              cy="97"
              r="8.5"
              fill={colors.skin}
              stroke={INK}
              strokeWidth="2.6"
            />
            <circle
              cx="140"
              cy="97"
              r="8.5"
              fill={colors.skin}
              stroke={INK}
              strokeWidth="2.6"
            />

            {/* Pearl earrings for Auntie Rose */}
            {personaId === "rose" && (
              <g>
                <circle
                  cx="60"
                  cy="107"
                  r="4.3"
                  fill="#FFF9F0"
                  stroke={INK}
                  strokeWidth="2"
                />
                <circle
                  cx="140"
                  cy="107"
                  r="4.3"
                  fill="#FFF9F0"
                  stroke={INK}
                  strokeWidth="2"
                />
              </g>
            )}

            {/* Face base */}
            <rect
              x="62"
              y="50"
              width="76"
              height="84"
              rx="36"
              fill={colors.skin}
              stroke={INK}
              strokeWidth="3"
            />

            {/* Soft cheeks */}
            <ellipse
              cx="77"
              cy="106"
              rx="6.5"
              ry="3.6"
              fill={colors.blush}
              opacity={isLaugh ? 0.55 : 0.28}
            />
            <ellipse
              cx="123"
              cy="106"
              rx="6.5"
              ry="3.6"
              fill={colors.blush}
              opacity={isLaugh ? 0.55 : 0.28}
            />

            {/* Phone screen glow on face */}
            {isPhone && (
              <ellipse
                className="podium-persona__phone-glow"
                cx="100"
                cy="112"
                rx="30"
                ry="18"
                fill="#8CF6DD"
                opacity="0.35"
              />
            )}

            {/* Front hair */}
            {personaId === "tan" && (
              <g>
                <path
                  d="M61 84 C59 54 75 40 100 40 C125 40 141 54 139 84 C134 72 126 62 114 60 C102 58 84 64 68 72 Z"
                  fill={colors.hair}
                  stroke={INK}
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                {/* Silver streaks at temples */}
                <path
                  d="M64 78 Q68 68 74 66 M136 78 Q132 68 126 66"
                  stroke="#B8C0D9"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            )}

            {personaId === "mei" && (
              <path
                d="M60 88 C62 56 76 44 100 44 C124 44 138 56 140 88 C132 72 122 65 110 62 C98 69 80 73 60 88 Z"
                fill={colors.hair}
                stroke={INK}
                strokeWidth="3"
                strokeLinejoin="round"
              />
            )}

            {personaId === "rose" && (
              <path
                d="M61 86 C62 55 78 44 100 44 C122 44 138 55 139 86 C128 70 116 62 100 62 C84 62 72 70 61 86 Z"
                fill={colors.hair}
                stroke={INK}
                strokeWidth="3"
                strokeLinejoin="round"
              />
            )}

            {/* Brows, Eyes, Nose, Mouth */}
            <g className="podium-persona__brows">{renderBrows()}</g>
            <g className="podium-persona__eyes">{renderEyes()}</g>

            {/* Nose */}
            <path
              d="M100 97 L98 104 Q100 106 103 104"
              stroke={INK}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />

            {/* Mouth */}
            {renderMouth()}

            {/* Rectangular glasses for Mr Tan */}
            {personaId === "tan" && (
              <g>
                <rect
                  x="70"
                  y="85"
                  width="26"
                  height="17"
                  rx="4"
                  fill="rgba(141, 180, 255, 0.16)"
                  stroke={INK}
                  strokeWidth="2.8"
                />
                <rect
                  x="104"
                  y="85"
                  width="26"
                  height="17"
                  rx="4"
                  fill="rgba(141, 180, 255, 0.16)"
                  stroke={INK}
                  strokeWidth="2.8"
                />
                <line
                  x1="96"
                  y1="93"
                  x2="104"
                  y2="93"
                  stroke={INK}
                  strokeWidth="2.8"
                />
                <line
                  x1="62"
                  y1="92"
                  x2="70"
                  y2="92"
                  stroke={INK}
                  strokeWidth="2.4"
                />
                <line
                  x1="130"
                  y1="92"
                  x2="138"
                  y2="92"
                  stroke={INK}
                  strokeWidth="2.4"
                />
              </g>
            )}
          </g>
        </g>

        {/* Glowing smartphone foreground overlay for phone pose */}
        <g
          className="podium-persona__phone-group"
          style={{
            opacity: isPhone ? 1 : 0,
            transform: isPhone ? "translate(0px, 0px)" : "translate(0px, 28px)",
          }}
        >
          <rect
            x="79"
            y="168"
            width="42"
            height="58"
            rx="8"
            fill="#192038"
            stroke={INK}
            strokeWidth="2.8"
          />
          <rect
            x="84"
            y="174"
            width="32"
            height="44"
            rx="4"
            fill="#8CF6DD"
          />
          <line
            x1="90"
            y1="184"
            x2="110"
            y2="184"
            stroke="#1C1F3A"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.4"
          />
          <line
            x1="90"
            y1="192"
            x2="105"
            y2="192"
            stroke="#1C1F3A"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.3"
          />
          {/* Fingers holding phone */}
          <ellipse
            cx="77"
            cy="196"
            rx="6.5"
            ry="10"
            fill={colors.skin}
            stroke={INK}
            strokeWidth="2.4"
          />
          <ellipse
            cx="123"
            cy="196"
            rx="6.5"
            ry="10"
            fill={colors.skin}
            stroke={INK}
            strokeWidth="2.4"
          />
        </g>

        {/* Clapping hands foreground overlay */}
        <g
          className="podium-persona__clap-group"
          style={{
            opacity: isClap ? 1 : 0,
            transform: isClap ? "translate(0px, 0px)" : "translate(0px, 26px)",
          }}
        >
          <g className="podium-persona__clap-l">
            <rect
              x="72"
              y="174"
              width="20"
              height="32"
              rx="9"
              transform="rotate(-14 82 190)"
              fill={colors.skin}
              stroke={INK}
              strokeWidth="2.5"
            />
          </g>
          <g className="podium-persona__clap-r">
            <rect
              x="108"
              y="174"
              width="20"
              height="32"
              rx="9"
              transform="rotate(14 118 190)"
              fill={colors.skin}
              stroke={INK}
              strokeWidth="2.5"
            />
          </g>
          {/* Clap motion sparks */}
          <g
            stroke={colors.lineColor}
            strokeWidth="2.8"
            strokeLinecap="round"
          >
            <line x1="100" y1="156" x2="100" y2="165" />
            <line x1="84" y1="161" x2="90" y2="167" />
            <line x1="116" y1="161" x2="110" y2="167" />
          </g>
        </g>

        {/* Subtle pose expression accents (puzzled "?" / laugh lines) */}
        <g
          className="podium-persona__fx"
          style={{ opacity: isPuzzled ? 1 : 0 }}
        >
          <text
            x="154"
            y="64"
            fill={colors.lineColor}
            fontSize="24"
            fontWeight="800"
            fontFamily="Bricolage Grotesque, sans-serif"
          >
            ?
          </text>
        </g>
        <g
          className="podium-persona__fx"
          style={{ opacity: isLaugh ? 1 : 0 }}
          stroke={colors.lineColor}
          strokeWidth="2.8"
          strokeLinecap="round"
        >
          <line x1="42" y1="74" x2="50" y2="79" />
          <line x1="40" y1="86" x2="48" y2="86" />
          <line x1="158" y1="74" x2="150" y2="79" />
          <line x1="160" y1="86" x2="152" y2="86" />
        </g>
      </g>
    </svg>
  );
}

export default Persona;
