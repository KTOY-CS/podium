import type { ScenarioId } from "../../../shared/schemas";

export interface ScenarioIconProps {
  scenarioId: ScenarioId;
  className?: string;
}

export function ScenarioIcon({ scenarioId, className }: ScenarioIconProps) {
  switch (scenarioId) {
    case "club":
      // Classic Club: Stage lectern with microphone & warm spotlight beam
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M20 4 L35 28 L5 28 Z"
            fill="#F5C451"
            fillOpacity="0.16"
          />
          <circle cx="20" cy="6.5" r="2.5" fill="#F5C451" />
          <path
            d="M17.5 18.5 C17.5 14.5 21 13.5 22.5 15"
            stroke="#F3F5FF"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="23" cy="15.5" r="2" fill="#8DB4FF" />
          <path
            d="M10 19.5 L30 19.5 L27.5 24 L12.5 24 Z"
            fill="#2E3B6E"
            stroke="#F5C451"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M16.5 24 L23.5 24 L25 33 L15 33 Z"
            fill="#1C2245"
            stroke="#8DB4FF"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect x="12" y="33" width="16" height="3" rx="1.5" fill="#F5C451" />
        </svg>
      );

    case "pitch":
      // Seed Pitch: Ascending traction chart & rocket spark
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="5"
            y="8"
            width="30"
            height="22"
            rx="4"
            fill="#1B2645"
            stroke="#5FD6B4"
            strokeWidth="1.6"
          />
          <path
            d="M11 24 L17 19 L22 21.5 L29 13"
            stroke="#5FD6B4"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M24.5 13 H29 V17.5"
            stroke="#F5C451"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="11" cy="24" r="2" fill="#8DB4FF" />
          <circle cx="17" cy="19" r="2" fill="#5FD6B4" />
          <circle cx="22" cy="21.5" r="2" fill="#5FD6B4" />
          <path
            d="M15 34 H25 M20 30 V34"
            stroke="#8DB4FF"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case "hotseat":
      // Hot Seat: Focused interview spotlight & live Q&A soundwaves
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M20 4 L34 34 L6 34 Z"
            fill="#FF94B7"
            fillOpacity="0.14"
          />
          <rect
            x="14"
            y="10"
            width="12"
            height="14"
            rx="6"
            fill="#2B2148"
            stroke="#FF94B7"
            strokeWidth="1.8"
          />
          <path
            d="M10 19 C10 24.5 14.5 28.5 20 28.5 C25.5 28.5 30 24.5 30 19"
            stroke="#8DB4FF"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M20 28.5 V34 M15 34 H25"
            stroke="#F5C451"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M6.5 14.5 C5.2 16 5.2 18.5 6.5 20 M33.5 14.5 C34.8 16 34.8 18.5 33.5 20"
            stroke="#FF94B7"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case "toast":
      // Big Room / Toast: Clinking celebration glasses with stage sparkles
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          {/* Left glass */}
          <path
            d="M9 14 L15.5 12 L17.5 20.5 C18 22.8 16.5 25 14.2 25.5 C11.9 26 9.8 24.5 9.3 22.2 Z"
            fill="#F5C451"
            fillOpacity="0.22"
            stroke="#F5C451"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M14.2 25.5 L15.8 32.5 M12.2 33.3 L19.2 31.7"
            stroke="#F5C451"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* Right glass */}
          <path
            d="M31 14 L24.5 12 L22.5 20.5 C22 22.8 23.5 25 25.8 25.5 C28.1 26 30.2 24.5 30.7 22.2 Z"
            fill="#FF94B7"
            fillOpacity="0.22"
            stroke="#FF94B7"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M25.8 25.5 L24.2 32.5 M20.8 31.7 L27.8 33.3"
            stroke="#FF94B7"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* Sparkles */}
          <path
            d="M20 5 V9 M18 7 H22"
            stroke="#F5C451"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <circle cx="14.5" cy="8.5" r="1.2" fill="#5FD6B4" />
          <circle cx="25.5" cy="8.5" r="1.2" fill="#8DB4FF" />
        </svg>
      );

    case "hackathon":
      // Google Hackathon: Gemini 4-point spark + code brackets
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 14 L6.5 20 L12 26"
            stroke="#8DB4FF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M28 14 L33.5 20 L28 26"
            stroke="#5FD6B4"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 8 C20.8 14.2 22.8 16.2 29 17 C22.8 17.8 20.8 19.8 20 26 C19.2 19.8 17.2 17.8 11 17 C17.2 16.2 19.2 14.2 20 8 Z"
            fill="#F5C451"
            fillOpacity="0.28"
            stroke="#F5C451"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="31" r="2" fill="#5FD6B4" />
        </svg>
      );

    case "boardroom":
      // Executive Boardroom: Sleek briefcase & strategy trend bar
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M15 12 V9.5 C15 8.4 15.9 7.5 17 7.5 H23 C24.1 7.5 25 8.4 25 9.5 V12"
            stroke="#F5C451"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <rect
            x="6"
            y="12"
            width="28"
            height="20"
            rx="4"
            fill="#1D264A"
            stroke="#8DB4FF"
            strokeWidth="1.7"
          />
          <path
            d="M6 20 H34"
            stroke="#8DB4FF"
            strokeWidth="1.5"
            strokeOpacity="0.65"
          />
          <rect x="17" y="18" width="6" height="4" rx="1.2" fill="#F5C451" />
        </svg>
      );

    case "classroom":
      // The Classroom: Open book & glowing idea bulb
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M20 18 C16.5 16 11.5 16 7 17.5 V31.5 C11.5 30 16.5 30 20 32 C23.5 30 28.5 30 33 31.5 V17.5 C28.5 16 23.5 16 20 18 Z"
            fill="#1D264A"
            stroke="#5FD6B4"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M20 18 V32" stroke="#5FD6B4" strokeWidth="1.5" />
          <circle
            cx="20"
            cy="10"
            r="4.2"
            fill="#F5C451"
            fillOpacity="0.28"
            stroke="#F5C451"
            strokeWidth="1.6"
          />
          <path
            d="M20 3 V4.5 M13.5 6.5 L14.8 7.5 M26.5 6.5 L25.2 7.5"
            stroke="#F5C451"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );

    case "press":
      // Live Press: Broadcast studio mic & ON-AIR signal rings
      return (
        <svg
          className={className}
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="7"
            y="8"
            width="26"
            height="10"
            rx="5"
            fill="#FF94B7"
            fillOpacity="0.16"
            stroke="#FF94B7"
            strokeWidth="1.6"
          />
          <circle cx="13" cy="13" r="2.2" fill="#FF94B7" />
          <path
            d="M18 13 H28"
            stroke="#F3F5FF"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M14 23 C14 20.5 16.5 19.5 20 19.5 C23.5 19.5 26 20.5 26 23 V26 C26 28.8 23.3 31 20 31 C16.7 31 14 28.8 14 26 Z"
            fill="#232B52"
            stroke="#8DB4FF"
            strokeWidth="1.6"
          />
          <path
            d="M20 31 V35 M15 35 H25"
            stroke="#F5C451"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}
