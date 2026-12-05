import { useCallback, useEffect, useRef, useState } from "react";
import { PERSONAS } from "../../../shared/personas";
import {
  SCENARIOS,
  SCENARIO_LIST,
  scenarioToAudienceProfile,
} from "../../../shared/scenarios";
import {
  PERSONA_IDS,
  PRESET_IDS,
  type AudienceProfile,
  type PersonaId,
  type PresetId,
  type ScenarioId,
} from "../../../shared/schemas";
import { TIMING_PRESETS } from "../../../shared/timing";
import { fetchTopic, postAudience } from "../api";
import { Persona, type Pose } from "../components/Persona";
import { ScenarioIcon } from "../components/ScenarioIcon";
import type { PracticeMode, SessionConfig } from "../types";
import "./SetupPage.css";

export interface SetupPageProps {
  initialConfig: SessionConfig;
  healthMode: "gemini" | "demo";
  healthLoading: boolean;
  autoFetchTopic?: boolean;
  onStart: (config: SessionConfig) => void;
  onHome?: () => void;
}

const QUICK_AUDIENCE_CHIPS = [
  "Investors at a pitch",
  "Hackathon judges",
  "Job interview panel",
  "Wedding dinner",
] as const;

const PREVIEW_POSES: Record<PersonaId, Pose> = {
  tan: "idle",
  mei: "lean",
  rose: "nod",
};

function PodiumLogo() {
  return (
    <svg
      className="setup-brand__logo"
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      {/* Spotlight beam */}
      <path
        d="M24 3 L41 36 L7 36 Z"
        fill="url(#podium-beam)"
        opacity="0.7"
      />
      {/* Spotlight lamp */}
      <circle cx="24" cy="6" r="3.5" fill="#F5C451" />
      {/* Mic stem */}
      <path
        d="M20 20 C20 15 24 14 25 16"
        stroke="#F3F5FF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="25.5" cy="16.5" r="2.2" fill="#5FD6B4" />
      {/* Lectern desk */}
      <path
        d="M11 22 L37 22 L34 27 L14 27 Z"
        fill="#2E3B6E"
        stroke="#F5C451"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Lectern column */}
      <path
        d="M20 27 L28 27 L30 41 L18 41 Z"
        fill="#1E2344"
        stroke="#8DB4FF"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Base */}
      <rect
        x="13"
        y="40"
        width="22"
        height="4"
        rx="2"
        fill="#F5C451"
      />
      <defs>
        <linearGradient
          id="podium-beam"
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

export function SetupPage({
  initialConfig,
  healthMode,
  healthLoading,
  autoFetchTopic = false,
  onStart,
  onHome,
}: SetupPageProps) {
  const [scenarioId, setScenarioId] = useState<ScenarioId>(
    initialConfig.scenarioId
  );
  const [mode, setMode] = useState<PracticeMode>(initialConfig.mode);
  const [topic, setTopic] = useState(initialConfig.topic);
  const [wordOfDay, setWordOfDay] = useState(initialConfig.wordOfDay);
  const [wordMeaning, setWordMeaning] = useState(initialConfig.wordMeaning);
  const [presetId, setPresetId] = useState<PresetId>(initialConfig.presetId);
  const [curveball, setCurveball] = useState(initialConfig.curveball);
  const [qna, setQna] = useState(initialConfig.qna);
  const [camera, setCamera] = useState(() => {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("camera");
      if (param === "0") return false;
    }
    return initialConfig.camera;
  });
  const [liveRoom, setLiveRoom] = useState(initialConfig.liveRoom);
  const [sounds, setSounds] = useState(initialConfig.sounds);

  // Custom audience builder state
  const [customAudience, setCustomAudience] = useState<AudienceProfile | null>(
    initialConfig.audienceProfile ?? null
  );
  const [audienceQuery, setAudienceQuery] = useState("");
  const [audienceLoading, setAudienceLoading] = useState(false);
  const [audienceError, setAudienceError] = useState<string | null>(null);

  // Topic generator state
  const [topicLoading, setTopicLoading] = useState(false);
  const [topicError, setTopicError] = useState<string | null>(null);
  const sampleIdxRef = useRef(0);

  // Mic & camera live check state
  const [checkingDevices, setCheckingDevices] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [audioDeviceId, setAudioDeviceId] = useState(
    initialConfig.audioDeviceId ?? ""
  );
  const [videoDeviceId, setVideoDeviceId] = useState(
    initialConfig.videoDeviceId ?? ""
  );
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceInfo, setDeviceInfo] = useState<{
    audioLabel: string;
    audioState: string;
    videoLabel: string;
    videoState: string;
    audioCtxState: string;
  } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const scenario = SCENARIOS[scenarioId];

  const stopDeviceCheck = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setMicLevel(0);
    setDeviceInfo(null);
    setCheckingDevices(false);
  }, []);

  useEffect(() => {
    return () => {
      stopDeviceCheck();
    };
  }, [stopDeviceCheck]);

  const handleFetchTopic = useCallback(
    async (targetScenarioId: ScenarioId) => {
      setTopicLoading(true);
      setTopicError(null);
      try {
        const res = await fetchTopic(targetScenarioId);
        setTopic(res.topic);
        setWordOfDay(res.wordOfDay);
        setWordMeaning(res.meaning);
      } catch {
        const samples = SCENARIOS[targetScenarioId].samplePrompts;
        sampleIdxRef.current = (sampleIdxRef.current + 1) % samples.length;
        const fallback = samples[sampleIdxRef.current];
        setTopic(fallback.topic);
        setWordOfDay(fallback.wordOfDay);
        setWordMeaning(fallback.meaning);
        setTopicError("Loaded a built-in prompt while offline.");
      } finally {
        setTopicLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (autoFetchTopic) {
      void handleFetchTopic(scenarioId);
    }
    // Only trigger when explicitly entering Setup for a fresh topic
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFetchTopic]);

  const handleSelectScenario = (nextId: ScenarioId) => {
    const nextScenario = SCENARIOS[nextId];
    setScenarioId(nextId);
    setCustomAudience(null);
    setAudienceError(null);
    setTopicError(null);

    if (mode !== "prepared") {
      setPresetId(nextScenario.defaultPresetId);
    }
    if (nextScenario.forceQna) {
      setQna(true);
    }

    const firstSample = nextScenario.samplePrompts[0];
    setTopic(firstSample.topic);
    setWordOfDay(firstSample.wordOfDay);
    setWordMeaning(firstSample.meaning);
  };

  const handleModeChange = (nextMode: PracticeMode) => {
    setMode(nextMode);
    if (nextMode === "prepared") {
      setPresetId("prepared");
      setCurveball(false);
    } else if (nextMode === "elevator") {
      setPresetId("tableTopics");
      setCurveball(false);
      setQna(false);
    } else if (nextMode === "rapidQna") {
      setPresetId("tableTopics");
      setQna(true);
      setCurveball(true);
    } else if (nextMode === "storytelling") {
      setPresetId("pitch");
      setCurveball(true);
      setCamera(true);
    } else {
      setPresetId(SCENARIOS[scenarioId].defaultPresetId);
    }
  };

  const handleBuildAudience = async (descriptionOverride?: string) => {
    const desc = (descriptionOverride ?? audienceQuery).trim();
    if (desc.length < 3) {
      setAudienceError("Describe your room in at least 3 characters.");
      return;
    }
    setAudienceLoading(true);
    setAudienceError(null);
    try {
      const profile = await postAudience({ description: desc });
      setCustomAudience(profile);
    } catch (err) {
      setAudienceError(
        err instanceof Error
          ? err.message
          : "Could not build custom audience. Try again."
      );
    } finally {
      setAudienceLoading(false);
    }
  };

  const startDeviceCheck = useCallback(
    async (nextAudioId?: string, nextVideoId?: string) => {
      stopDeviceCheck();
      setDeviceError(null);
      setCheckingDevices(true);

      const useAudioId = nextAudioId ?? audioDeviceId;
      const useVideoId = nextVideoId ?? videoDeviceId;

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("This browser does not support mic/camera access.");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: false,
            autoGainControl: true,
            ...(useAudioId ? { deviceId: { exact: useAudioId } } : {}),
          },
          video: camera
            ? {
                width: { ideal: 640 },
                height: { ideal: 480 },
                ...(useVideoId
                  ? { deviceId: { exact: useVideoId } }
                  : { facingMode: "user" }),
              }
            : false,
        });

        streamRef.current = stream;

        const audioTrack = stream.getAudioTracks()[0];
        const videoTrack = stream.getVideoTracks()[0];

        if (navigator.mediaDevices.enumerateDevices) {
          const all = await navigator.mediaDevices.enumerateDevices();
          setAudioDevices(all.filter((d) => d.kind === "audioinput"));
          setVideoDevices(all.filter((d) => d.kind === "videoinput"));
        }

        if (camera && videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.onloadedmetadata = () => {
            void videoRef.current?.play().catch(() => {});
          };
          void videoRef.current.play().catch(() => {});
        }

        let ctxState = "unavailable";
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === "suspended") {
            await ctx.resume().catch(() => {});
          }
          ctxState = ctx.state;
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          const silentGain = ctx.createGain();
          silentGain.gain.value = 0;
          source.connect(analyser);
          analyser.connect(silentGain);
          silentGain.connect(ctx.destination);

          const data = new Uint8Array(analyser.fftSize);
          const tick = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteTimeDomainData(data);
            let sumSq = 0;
            for (let i = 0; i < data.length; i++) {
              const centered = (data[i] - 128) / 128;
              sumSq += centered * centered;
            }
            const rms = Math.sqrt(sumSq / data.length);
            const pct = Math.min(100, Math.round(rms * 380));
            setMicLevel(pct);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }

        setDeviceInfo({
          audioLabel: audioTrack?.label || "Unknown mic",
          audioState: audioTrack
            ? `${audioTrack.readyState}${audioTrack.muted ? " (muted)" : ""}`
            : "none",
          videoLabel: videoTrack?.label || (camera ? "No camera track" : "Camera off"),
          videoState: videoTrack
            ? `${videoTrack.readyState}${videoTrack.muted ? " (muted)" : ""}`
            : "off",
          audioCtxState: ctxState,
        });
      } catch (err) {
        stopDeviceCheck();
        setDeviceError(
          err instanceof Error
            ? err.message
            : "Could not access microphone or camera."
        );
      }
    },
    [audioDeviceId, camera, stopDeviceCheck, videoDeviceId]
  );

  const handleToggleDeviceCheck = async () => {
    if (checkingDevices) {
      stopDeviceCheck();
      return;
    }
    await startDeviceCheck();
  };

  // Re-attach video stream once the <video> element mounts or stream changes
  useEffect(() => {
    if (checkingDevices && camera && streamRef.current && videoRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        videoRef.current.onloadedmetadata = () => {
          void videoRef.current?.play().catch(() => {});
        };
        void videoRef.current.play().catch(() => {});
      }
    }
  }, [checkingDevices, camera, deviceInfo]);

  const canStart = topic.trim().length > 0;

  const launchStage = () => {
    if (!canStart) return;
    stopDeviceCheck();

    const effectiveAudience =
      customAudience ??
      (scenarioId === "club" ? undefined : scenarioToAudienceProfile(scenarioId));

    onStart({
      mode,
      scenarioId,
      topic: topic.trim(),
      wordOfDay: wordOfDay.trim(),
      wordMeaning: wordMeaning.trim(),
      presetId,
      curveball,
      qna: scenario.forceQna ? true : qna,
      camera,
      sounds,
      liveRoom,
      audioDeviceId: audioDeviceId || undefined,
      videoDeviceId: videoDeviceId || undefined,
      audienceProfile: effectiveAudience,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    launchStage();
  };

  // Build preview list for the right panel
  const previewPersonas = PERSONA_IDS.map((slot) => {
    const customSlot = customAudience?.personas.find((p) => p.slot === slot);
    if (customSlot) {
      return {
        slot,
        name: customSlot.name,
        role: customSlot.role,
        wants: customSlot.wants,
        loses: customSlot.loses,
        colors: customSlot.colors,
      };
    }
    const override = scenario.personaOverrides[slot];
    const base = PERSONAS[slot];
    return {
      slot,
      name: override.name,
      role: override.role,
      wants: override.wants,
      loses: override.loses,
      colors: override.colors ?? base.colors,
    };
  });

  const healthLabel = healthLoading
    ? "Checking connection..."
    : healthMode === "gemini"
      ? "Gemini connected"
      : "Demo mode, no Gemini key";

  const healthClass = healthLoading
    ? "setup-health--loading"
    : healthMode === "gemini"
      ? "setup-health--gemini"
      : "setup-health--demo";

  return (
    <div className="setup-page">
      <header className="setup-header">
        {onHome ? (
          <button
            type="button"
            className="setup-brand setup-brand--btn"
            onClick={onHome}
            title="Back to Podium home"
          >
            <PodiumLogo />
            <span className="setup-brand__name">Podium</span>
          </button>
        ) : (
          <div className="setup-brand">
            <PodiumLogo />
            <span className="setup-brand__name">Podium</span>
          </div>
        )}

        <div
          className={`setup-health ${healthClass}`}
          role="status"
          aria-live="polite"
          data-testid="health-chip"
        >
          <span className="setup-health__dot" aria-hidden="true" />
          <span>{healthLabel}</span>
        </div>
      </header>

      <section className="setup-hero setup-hero--split">
        <div className="setup-hero__copy">
          <span className="setup-hero__eyebrow">
            Voice + Webcam Body-Language Studio
          </span>
          <h1 className="setup-hero__title">
            Rehearse in front of a room that{" "}
            <span className="setup-hero__accent">reacts.</span>
          </h1>
          <p className="setup-hero__subtitle">
            Step onto a virtual stage with live voice and webcam body-language
            coaching. Three expressive listeners lean in, laugh, or check their
            phones in real time—then deliver a grounded Toastmasters evaluation.
          </p>

          <div className="setup-hero__actions">
            <button
              type="button"
              className="setup-cta setup-cta--hero"
              disabled={!canStart}
              onClick={launchStage}
            >
              Start rehearsing now →
            </button>
            <button
              type="button"
              className="setup-hero__secondary"
              onClick={() => {
                document
                  .getElementById("setup-scenarios")
                  ?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              Pick a room &amp; customize
            </button>
          </div>

          <div className="setup-journey" aria-label="How Podium works">
            <div className="setup-journey__step">
              <span className="setup-journey__num">1</span>
              <span>Pick your stage &amp; audience</span>
            </div>
            <div className="setup-journey__step">
              <span className="setup-journey__num">2</span>
              <span>Speak &amp; act on webcam</span>
            </div>
            <div className="setup-journey__step">
              <span className="setup-journey__num">3</span>
              <span>Get Toastmasters coaching</span>
            </div>
          </div>
        </div>

        {/* Live Spotlight Audience Preview */}
        <div className="hero-stage" aria-label="Live audience preview">
          <div className="hero-stage__topbar">
            <span className="hero-stage__pill">
              <ScenarioIcon
                scenarioId={scenarioId}
                className="hero-stage__pill-icon"
              />
              {customAudience ? customAudience.room : scenario.name}
            </span>
            <span className="hero-stage__live-tag">Live reactions</span>
          </div>

          <div className="hero-stage__row">
            {previewPersonas.map((p, idx) => {
              const sampleBubbles = [
                "Prove that point!",
                "Love that gesture!",
                "Felt that story!",
              ];
              return (
                <div key={p.slot} className="hero-stage__seat">
                  <span className="hero-stage__bubble">
                    {sampleBubbles[idx]}
                  </span>
                  <Persona
                    personaId={p.slot}
                    pose={PREVIEW_POSES[p.slot]}
                    colorOverrides={p.colors}
                    title={p.name}
                    className="hero-stage__svg"
                  />
                  <span className="hero-stage__name">{p.name}</span>
                  <span className="hero-stage__role">{p.role}</span>
                </div>
              );
            })}
          </div>

          <div className="hero-stage__footer">
            <span>🎤 Real-time fillers &amp; pace</span>
            <span>📷 Body-language cues</span>
            <span>🔔 Toastmasters timing bell</span>
          </div>
        </div>
      </section>

      <section
        id="setup-scenarios"
        className="setup-scenarios"
        aria-label="Scenario rooms"
      >
        <div className="setup-section-head">
          <p className="setup-section-label">Choose your stage</p>
          <span className="setup-section-hint">
            Selecting a room sets your audience, prompt, and timing automatically
          </span>
        </div>
        <div className="setup-scenario-grid">
          {SCENARIO_LIST.map((room) => {
            const active = room.id === scenarioId;
            const [shortTitle, tagline] = room.name.split(" — ");
            const timingBadge = room.forceQna
              ? "Q&A On"
              : TIMING_PRESETS[room.defaultPresetId].label.match(/\(([^)]+)\)/)?.[1] ??
                "1–2 min";

            return (
              <button
                key={room.id}
                type="button"
                className={`scenario-card scenario-card--${room.id}${
                  active ? " scenario-card--active" : ""
                }`}
                aria-pressed={active}
                onClick={() => handleSelectScenario(room.id)}
              >
                <div className="scenario-card__header">
                  <span
                    className={`scenario-card__icon-wrap scenario-card__icon-wrap--${room.id}`}
                  >
                    <ScenarioIcon
                      scenarioId={room.id}
                      className="scenario-card__icon"
                    />
                  </span>
                  <span className="scenario-card__tag">{timingBadge}</span>
                </div>
                <span className="scenario-card__title">
                  {shortTitle || room.name}
                </span>
                <span className="scenario-card__subtitle">
                  {tagline ? `${tagline} — ${room.subtitle}` : room.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="setup-grid">
        {/* Left panel: Session configuration */}
        <form className="setup-panel" onSubmit={handleSubmit}>
          <div className="setup-panel__heading">
            <h2 className="setup-panel__title">Set the stage</h2>
          </div>

          <div
            className="practice-radios practice-radios--expanded"
            role="radiogroup"
            aria-label="Practice type"
          >
            {(
              [
                {
                  id: "tableTopics" as const,
                  title: "Table Topics",
                  desc: "Impromptu 1–2 min thinking on your feet with optional curveballs.",
                },
                {
                  id: "prepared" as const,
                  title: "Prepared Speech",
                  desc: "5–7 min structured rehearsal run with curveballs off.",
                },
                {
                  id: "elevator" as const,
                  title: "Elevator Pitch",
                  desc: "High-impact 1–2 min sprint focused on hook, proof, and ask.",
                },
                {
                  id: "rapidQna" as const,
                  title: "Rapid-Fire Q&A",
                  desc: "Short opening + guaranteed tough pushback from the front row.",
                },
                {
                  id: "storytelling" as const,
                  title: "Story & Body Acting",
                  desc: "2–3 min expressive delivery with webcam gestures & punchlines.",
                },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className={`practice-radio${
                  mode === opt.id ? " practice-radio--selected" : ""
                }`}
              >
                <input
                  type="radio"
                  name="practiceMode"
                  value={opt.id}
                  checked={mode === opt.id}
                  onChange={() => handleModeChange(opt.id)}
                />
                <span className="practice-radio__title">{opt.title}</span>
                <span className="practice-radio__desc">{opt.desc}</span>
              </label>
            ))}
          </div>

          <div className="setup-field">
            <div className="setup-field__header">
              <label className="setup-label" htmlFor="setup-topic">
                Topic
              </label>
              <button
                type="button"
                className="setup-btn-ghost"
                onClick={() => void handleFetchTopic(scenarioId)}
                disabled={topicLoading}
              >
                {topicLoading ? "Generating..." : "New topic"}
              </button>
            </div>
            <textarea
              id="setup-topic"
              className="setup-textarea"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="What are you speaking about today?"
              maxLength={400}
              required
            />
            {topicError && <p className="setup-inline-error">{topicError}</p>}
          </div>

          <div className="setup-row-2">
            <div className="setup-field">
              <div className="setup-field__header">
                <label className="setup-label" htmlFor="setup-word">
                  {scenario.keyPhraseLabel}
                </label>
              </div>
              <input
                id="setup-word"
                type="text"
                className="setup-input"
                value={wordOfDay}
                onChange={(e) => setWordOfDay(e.target.value)}
                placeholder="e.g. resilient"
                maxLength={80}
                required
              />
              {wordMeaning && (
                <p className="setup-hint">
                  <strong>Meaning:</strong> {wordMeaning}
                </p>
              )}
            </div>

            <div className="setup-field">
              <div className="setup-field__header">
                <label className="setup-label" htmlFor="setup-preset">
                  Timing card
                </label>
              </div>
              <select
                id="setup-preset"
                className="setup-select"
                value={presetId}
                onChange={(e) => setPresetId(e.target.value as PresetId)}
              >
                {PRESET_IDS.map((id) => (
                  <option key={id} value={id}>
                    {TIMING_PRESETS[id].label}
                  </option>
                ))}
              </select>
              <p className="setup-hint">
                Green at {Math.round(TIMING_PRESETS[presetId].greenSec / 60)}m ·
                Red at {Math.round(TIMING_PRESETS[presetId].redSec / 60)}m
              </p>
            </div>
          </div>

          <div className="setup-toggles" aria-label="Stage options">
            <label className="toggle-row">
              <span className="toggle-row__copy">
                <span className="toggle-row__title">Throw me a curveball</span>
                <span className="toggle-row__desc">
                  Surprise mid-speech twist or physical acting prompt to test
                  composure.
                </span>
              </span>
              <span className="toggle-switch">
                <input
                  type="checkbox"
                  checked={curveball}
                  onChange={(e) => setCurveball(e.target.checked)}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </span>
            </label>

            <label
              className={`toggle-row${
                scenario.forceQna ? " toggle-row--locked" : ""
              }`}
            >
              <span className="toggle-row__copy">
                <span className="toggle-row__title">
                  Take a question at the end
                </span>
                <span className="toggle-row__desc">
                  {scenario.forceQna
                    ? "Always on for The Hot Seat — one panelist challenges you for 30s."
                    : "The most sceptical listener raises a hand for a 30-second Q&A."}
                </span>
              </span>
              <span className="toggle-switch">
                <input
                  type="checkbox"
                  checked={scenario.forceQna ? true : qna}
                  disabled={scenario.forceQna}
                  onChange={(e) => setQna(e.target.checked)}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </span>
            </label>

            <label className="toggle-row">
              <span className="toggle-row__copy">
                <span className="toggle-row__title">
                  Use my camera for body acting
                </span>
                <span className="toggle-row__desc">
                  React to gestures, leaning in, and eye contact alongside your
                  voice.
                </span>
              </span>
              <span className="toggle-switch">
                <input
                  type="checkbox"
                  checked={camera}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setCamera(next);
                    if (checkingDevices) {
                      stopDeviceCheck();
                    }
                  }}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </span>
            </label>

            <label className="toggle-row">
              <span className="toggle-row__copy">
                <span className="toggle-row__title">Live Audio Room</span>
                <span className="toggle-row__desc">
                  Stream real-time Gemini Live voice & webcam reactions (falls
                  back cleanly in demo mode).
                </span>
              </span>
              <span className="toggle-switch">
                <input
                  type="checkbox"
                  checked={liveRoom}
                  onChange={(e) => setLiveRoom(e.target.checked)}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </span>
            </label>

            <label className="toggle-row">
              <span className="toggle-row__copy">
                <span className="toggle-row__title">Room sounds</span>
                <span className="toggle-row__desc">
                  Subtle crowd murmurs, applause, and timing chimes during your
                  talk.
                </span>
              </span>
              <span className="toggle-switch">
                <input
                  type="checkbox"
                  checked={sounds}
                  onChange={(e) => setSounds(e.target.checked)}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </span>
            </label>
          </div>

          <div className="setup-actions">
            <button
              type="submit"
              className="setup-cta"
              disabled={!canStart}
            >
              Step up to the podium
            </button>

            <button
              type="button"
              className="setup-check-btn"
              onClick={() => void handleToggleDeviceCheck()}
            >
              {checkingDevices
                ? "Stop mic & camera check"
                : "Check my mic & camera"}
            </button>
          </div>

          {deviceError && (
            <p className="device-check__error" role="alert">
              {deviceError}
            </p>
          )}

          {checkingDevices && (
            <div className="device-check" aria-label="Mic and camera preview">
              {camera && (
                <div className="device-check__video-wrap">
                  <video
                    ref={videoRef}
                    className="device-check__video"
                    muted
                    playsInline
                    autoPlay
                  />
                </div>
              )}
              <div>
                {(audioDevices.length > 0 || (camera && videoDevices.length > 0)) && (
                  <div className="device-check__pickers">
                    {audioDevices.length > 0 && (
                      <label className="device-check__picker-label">
                        <span>Microphone</span>
                        <select
                          className="device-check__select"
                          value={audioDeviceId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAudioDeviceId(val);
                            void startDeviceCheck(val, videoDeviceId);
                          }}
                        >
                          <option value="">System default microphone</option>
                          {audioDevices.map((d, i) => (
                            <option key={d.deviceId || i} value={d.deviceId}>
                              {d.label || `Microphone ${i + 1}`}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {camera && videoDevices.length > 0 && (
                      <label className="device-check__picker-label">
                        <span>Camera</span>
                        <select
                          className="device-check__select"
                          value={videoDeviceId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVideoDeviceId(val);
                            void startDeviceCheck(audioDeviceId, val);
                          }}
                        >
                          <option value="">System default camera</option>
                          {videoDevices.map((d, i) => (
                            <option key={d.deviceId || i} value={d.deviceId}>
                              {d.label || `Camera ${i + 1}`}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}
                {deviceInfo && (
                  <p className="device-check__diag">
                    Active mic: <strong>{deviceInfo.audioLabel}</strong> ({deviceInfo.audioState}, audio: {deviceInfo.audioCtxState})
                    {camera && (
                      <>
                        {" · "}Active cam: <strong>{deviceInfo.videoLabel}</strong> ({deviceInfo.videoState})
                      </>
                    )}
                  </p>
                )}
                <div className="device-check__meter-label">
                  <span>Microphone level</span>
                  <span>{micLevel}%</span>
                </div>
                <div
                  className="device-check__meter"
                  role="progressbar"
                  aria-valuenow={micLevel}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Microphone input level"
                >
                  <div
                    className="device-check__meter-fill"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </form>

        {/* Right panel: Tonight's audience & Custom Audience builder */}
        <aside className="setup-panel" aria-label="Tonight's audience">
          <div className="setup-panel__heading">
            <h2 className="setup-panel__title">Tonight&apos;s audience</h2>
            <span
              className={`setup-panel__room-pill${
                customAudience ? " setup-panel__room-pill--custom" : ""
              }`}
              title={customAudience ? customAudience.room : scenario.name}
            >
              {customAudience ? customAudience.room : scenario.name}
            </span>
          </div>

          <div className="audience-list">
            {previewPersonas.map((p) => (
              <article key={p.slot} className="audience-card">
                <div className="audience-card__avatar">
                  <Persona
                    personaId={p.slot}
                    pose={PREVIEW_POSES[p.slot]}
                    colorOverrides={p.colors}
                    title={p.name}
                    className="audience-card__svg"
                  />
                </div>
                <div className="audience-card__info">
                  <div className="audience-card__name">{p.name}</div>
                  <div className="audience-card__role">{p.role}</div>
                  <p className="audience-card__trait audience-card__trait--wins">
                    <span className="audience-card__trait-label">
                      Wins them:{" "}
                    </span>
                    {p.wants}
                  </p>
                  <p className="audience-card__trait audience-card__trait--loses">
                    <span className="audience-card__trait-label">
                      Loses them:{" "}
                    </span>
                    {p.loses}
                  </p>
                </div>
              </article>
            ))}
          </div>

          <div className="custom-audience">
            <label className="setup-label" htmlFor="custom-audience-input">
              Who are you speaking to?
            </label>
            <input
              id="custom-audience-input"
              type="text"
              className="setup-input"
              style={{ marginTop: 6 }}
              value={audienceQuery}
              onChange={(e) => setAudienceQuery(e.target.value)}
              placeholder="e.g. Series A investors, thesis committee, wedding guests"
              maxLength={120}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleBuildAudience();
                }
              }}
            />

            <div
              className="custom-audience__chips"
              aria-label="Quick audience presets"
            >
              {QUICK_AUDIENCE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="custom-audience__chip"
                  onClick={() => {
                    setAudienceQuery(chip);
                    void handleBuildAudience(chip);
                  }}
                  disabled={audienceLoading}
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className="custom-audience__actions">
              <button
                type="button"
                className="custom-audience__build"
                onClick={() => void handleBuildAudience()}
                disabled={audienceLoading || audienceQuery.trim().length < 3}
              >
                {audienceLoading ? "Building room..." : "Build my audience"}
              </button>

              {customAudience && (
                <button
                  type="button"
                  className="custom-audience__reset"
                  onClick={() => {
                    setCustomAudience(null);
                    setAudienceQuery("");
                    setAudienceError(null);
                  }}
                >
                  Use default audience
                </button>
              )}
            </div>

            {audienceError && (
              <p className="setup-inline-error" role="alert">
                {audienceError}
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
