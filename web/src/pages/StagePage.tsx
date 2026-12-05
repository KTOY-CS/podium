import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  applyReactions,
  applause,
  initialAudience,
  poseOf,
  raiseHand,
  roomEnergy,
  tick,
  visibleBubble,
  type AudienceState,
} from "../../../shared/audience.js";
import { wordsPerMinute } from "../../../shared/audio.js";
import { EVALUATOR_VOICE, PERSONAS } from "../../../shared/personas.js";
import { SCENARIOS } from "../../../shared/scenarios.js";
import {
  PERSONA_IDS,
  type AttentionSnapshot,
  type BodyAct,
  type CurveballModel,
  type FillerMoment,
  type PersonaId,
  type QuestionModel,
  type WindowResult,
} from "../../../shared/schemas.js";
import { countAllFillers, countWords, stripVocalTags } from "../../../shared/text.js";
import {
  curveballAt,
  formatClock,
  lightAt,
  TIMING_PRESETS,
  type TimerLight,
} from "../../../shared/timing.js";
import {
  fetchCurveball,
  fetchQuestion,
  postWindow,
} from "../api.js";
import {
  AudienceRow,
  type AudienceSeatState,
} from "../components/AudienceRow.js";
import { ScenarioIcon } from "../components/ScenarioIcon.js";
import { sfx } from "../lib/sfx.js";
import { speak, stopSpeaking } from "../lib/voice.js";
import {
  Capture,
  type CapturedWindow,
  type PhaseSummary,
} from "../media/capture.js";
import { LiveSession } from "../media/liveSession.js";
import type { SessionConfig, SessionResult } from "../types.js";
import "./StagePage.css";

export interface StagePageProps {
  config: SessionConfig;
  mode: "gemini" | "demo";
  onComplete: (result: SessionResult) => void;
  onBack: () => void;
}

type StagePhase =
  | "opening"
  | "denied"
  | "intro"
  | "countdown"
  | "speaking"
  | "wrapping"
  | "question"
  | "answering"
  | "finishing";

const ANSWER_LIMIT_SEC = 60;
const MAX_IN_FLIGHT_WINDOWS = 3;
const WINDOW_TIMEOUT_MS = 15000;
const APPLAUSE_MS = 1200;
const MAX_WRAP_WAIT_MS = 1800;

function readSpeedMultiplier(): number {
  if (typeof window === "undefined") return 1;
  const raw = new URLSearchParams(window.location.search).get("speed");
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 1;
  return Math.min(20, Math.max(0.25, parsed));
}

function formatBodyActLabel(act: BodyAct): string {
  switch (act) {
    case "open_arms":
      return "Open arms";
    case "finger_count":
      return "Finger count";
    case "lean_in":
      return "Lean in";
    case "dramatic_act_out":
      return "Acting out";
    case "nod_emphasis":
      return "Strong nod";
    case "reading_notes":
      return "Reading notes";
    case "crossed_arms":
      return "Crossed arms";
    case "touching_face":
      return "Touching face";
    case "off_frame":
      return "Off frame";
    case "none":
    default:
      return "";
  }
}

const TIMER_CARD_COPY: Record<
  TimerLight,
  { badge: string; hint: string }
> = {
  none: { badge: "TIMING READY", hint: "Keep going — build your point" },
  green: { badge: "GREEN CARD", hint: "Minimum time reached — keep flowing" },
  amber: { badge: "YELLOW CARD", hint: "Start wrapping up your point" },
  red: { badge: "RED CARD — TIME'S UP", hint: "Bell rang — finish your closing line" },
  overtime: { badge: "OVERTIME", hint: "Over time — wrap up immediately!" },
};

export function StagePage({
  config,
  mode,
  onComplete,
  onBack,
}: StagePageProps) {
  const speed = useMemo(() => readSpeedMultiplier(), []);
  const scenario = SCENARIOS[config.scenarioId];
  const preset = TIMING_PRESETS[config.presetId];

  const [phase, setPhase] = useState<StagePhase>("opening");
  const [deniedReason, setDeniedReason] = useState<string>("");
  const [openAttempt, setOpenAttempt] = useState(0);
  const [hasVideo, setHasVideo] = useState(false);
  const [selectedAudioId, setSelectedAudioId] = useState(
    config.audioDeviceId ?? ""
  );
  const [selectedVideoId, setSelectedVideoId] = useState(
    config.videoDeviceId ?? ""
  );
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [countdownNum, setCountdownNum] = useState(3);

  const [audience, setAudience] = useState<AudienceState>(() =>
    initialAudience(performance.now())
  );
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerSec, setTimerSec] = useState(0);
  const [timerLight, setTimerLight] = useState<TimerLight>("none");
  const [answerRemainingSec, setAnswerRemainingSec] =
    useState(ANSWER_LIMIT_SEC);

  // Live peripheral meters
  const [liveWpm, setLiveWpm] = useState(0);
  const [livePauseSec, setLivePauseSec] = useState(0);
  const [livePauseCount, setLivePauseCount] = useState(0);
  const [liveLongestPauseSec, setLiveLongestPauseSec] = useState(0);
  const [liveFillersCount, setLiveFillersCount] = useState(0);
  const [recentFillerWords, setRecentFillerWords] = useState<string[]>([]);
  const [liveWordUses, setLiveWordUses] = useState(0);
  const [liveVocalRangeDb, setLiveVocalRangeDb] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [motionEnergy, setMotionEnergy] = useState(0);
  const [leanInActive, setLeanInActive] = useState(false);
  const [lastBodyAct, setLastBodyAct] = useState<BodyAct>("none");
  const [lastEyeContact, setLastEyeContact] = useState<boolean>(true);

  // Curveball, Q&A, Live captions
  const [activeCurveball, setActiveCurveball] =
    useState<CurveballModel | null>(null);
  const [question, setQuestion] = useState<QuestionModel | null>(null);
  const [speakingPersonaId, setSpeakingPersonaId] =
    useState<PersonaId | null>(null);
  const [liveStatus, setLiveStatus] = useState<
    "off" | "connecting" | "connected" | "fallback"
  >("off");
  const [liveCaption, setLiveCaption] = useState("");
  const [liveThinking, setLiveThinking] = useState(false);

  // Refs for non-blocking pipelines and rAF loop
  const captureRef = useRef<Capture | null>(null);
  const liveSessionRef = useRef<LiveSession | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const phaseRef = useRef<StagePhase>("opening");
  const audienceRef = useRef<AudienceState>(audience);
  const mountedRef = useRef(true);
  const completedRef = useRef(false);

  const speechWindowsRef = useRef<WindowResult[]>([]);
  const answerWindowsRef = useRef<WindowResult[]>([]);
  const fillersRef = useRef<FillerMoment[]>([]);
  const realtimeFillersCountRef = useRef(0);
  const realtimeWordsRef = useRef(0);
  const totalWordsRef = useRef(0);
  const wordUsesRef = useRef(0);
  const historyRef = useRef<AttentionSnapshot[]>([]);
  const lastHistorySecRef = useRef(-1);
  const latestReactionEndSecRef = useRef(-1);
  const lostWindowsRef = useRef(0);
  const inFlightPromisesRef = useRef<Set<Promise<void>>>(new Set());

  const speechSummaryRef = useRef<PhaseSummary | null>(null);
  const speechTimerSecRef = useRef(0);
  const prevLightRef = useRef<TimerLight>("none");

  const prefetchedCurveballRef = useRef<CurveballModel | null>(null);
  const curveballTriggerSecRef = useRef<number | null>(null);
  const curveballShownRef = useRef(false);
  const curveballTimeSecRef = useRef<number | undefined>(undefined);
  const activeTwistTextRef = useRef<string | undefined>(undefined);

  const questionRef = useRef<QuestionModel | null>(null);
  const hotseatTranscriptRef = useRef<string[]>([]);
  const liveVideoIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    audienceRef.current = audience;
  }, [audience]);

  // Resolve persona metadata (custom audience profile > scenario overrides > defaults)
  const personaMeta = useMemo(() => {
    const map = {} as Record<
      PersonaId,
      {
        name: string;
        role: string;
        voice: (typeof PERSONAS)["tan"]["voice"];
        fallbackPitch: number;
        fallbackRate: number;
        ttsStyle: string;
        colors: { top: string; accent: string; hair: string };
      }
    >;
    for (const id of PERSONA_IDS) {
      const base = PERSONAS[id];
      const custom = config.audienceProfile?.personas.find(
        (p) => p.slot === id
      );
      const override = scenario.personaOverrides[id];
      map[id] = {
        name: custom?.name ?? override.name ?? base.name,
        role: custom?.role ?? override.role ?? base.role,
        voice: custom?.voice ?? base.voice,
        fallbackPitch: base.fallbackPitch,
        fallbackRate: base.fallbackRate,
        ttsStyle: base.ttsStyle,
        colors: custom?.colors ?? override.colors ?? base.colors,
      };
    }
    return map;
  }, [config.audienceProfile, scenario]);

  // Configure sound mute state
  useEffect(() => {
    sfx.setMuted(!config.sounds);
    if (config.sounds) {
      sfx.unlock();
    }
  }, [config.sounds]);

  // Attach MediaStream to visible mirrored self-view <video>
  const bindVideoElement = useCallback((el: HTMLVideoElement | null) => {
    videoElRef.current = el;
    captureRef.current?.setPreviewVideo(el);
    if (el && streamRef.current) {
      if (el.srcObject !== streamRef.current) {
        el.srcObject = streamRef.current;
      }
      el.onloadedmetadata = () => {
        el.play().catch(() => {});
      };
      el.play().catch(() => {});
    }
  }, []);

  // Stop Live session & 1fps video interval
  const stopLive = useCallback(() => {
    if (liveVideoIntervalRef.current !== null) {
      window.clearInterval(liveVideoIntervalRef.current);
      liveVideoIntervalRef.current = null;
    }
    captureRef.current?.setPcmListener(null);
    liveSessionRef.current?.close();
    liveSessionRef.current = null;
    setLiveThinking(false);
  }, []);

  // Cleanup everything on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopSpeaking();
      sfx.stopMurmur();
      stopLive();
      captureRef.current?.close();
      captureRef.current = null;
    };
  }, [stopLive]);

  // Ensure live preview <video> always stays bound across StrictMode / phase transitions
  useEffect(() => {
    if (hasVideo && videoElRef.current && streamRef.current) {
      const el = videoElRef.current;
      if (el.srcObject !== streamRef.current) {
        el.srcObject = streamRef.current;
      }
      captureRef.current?.setPreviewVideo(el);
      el.play().catch(() => {});
    }
  }, [hasVideo, phase]);

  // Phase 1: Opening media devices (small settle delay avoids Windows camera handle collision after Setup preview or StrictMode)
  useEffect(() => {
    if (phase !== "opening") return;
    let cancelled = false;

    const openDevices = async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 150));
      if (cancelled) return;

      captureRef.current?.close();
      const cap = new Capture();
      captureRef.current = cap;

      try {
        const { hasVideo: videoOk, stream } = await cap.open(config.camera, {
          audioDeviceId: selectedAudioId || undefined,
          videoDeviceId: selectedVideoId || undefined,
        });
        if (cancelled) {
          cap.close();
          return;
        }
        streamRef.current = stream;
        setHasVideo(videoOk);
        if (videoElRef.current && videoOk) {
          cap.setPreviewVideo(videoElRef.current);
        }
        if (navigator.mediaDevices?.enumerateDevices) {
          navigator.mediaDevices
            .enumerateDevices()
            .then((all) => {
              if (cancelled) return;
              setAudioDevices(all.filter((d) => d.kind === "audioinput"));
              setVideoDevices(all.filter((d) => d.kind === "videoinput"));
            })
            .catch(() => {});
        }
        setPhase("intro");
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : "Microphone permission was denied.";
        setDeniedReason(msg);
        setPhase("denied");
      }
    };

    void openDevices();
    return () => {
      cancelled = true;
    };
  }, [phase, openAttempt, config.camera, selectedAudioId, selectedVideoId]);

  // Phase 2: Intro — read topic aloud, allow "I'm ready" to skip
  const startCountdown = useCallback(() => {
    stopSpeaking();
    sfx.unlock();
    void captureRef.current?.resumeAudio();
    setCountdownNum(3);
    setPhase("countdown");
  }, []);

  useEffect(() => {
    if (phase !== "intro") return;
    if (!config.sounds) return;

    const controller = new AbortController();
    const keyPart = config.wordOfDay
      ? ` <short pause> Try weaving in the phrase: ${config.wordOfDay}.`
      : "";
    const introText = `Your topic is: ${config.topic}${keyPart}`;

    void speak(introText, {
      voice: EVALUATOR_VOICE,
      style: "warm, clear stage host introducing a speaker",
      signal: controller.signal,
    }).then(() => {
      if (!controller.signal.aborted && phaseRef.current === "intro") {
        startCountdown();
      }
    });

    return () => {
      controller.abort();
      stopSpeaking();
    };
  }, [phase, config.sounds, config.topic, config.wordOfDay, startCountdown]);

  // Handle a 6s captured window (speech or answer) — Lesson 6 non-blocking pipeline
  const dispatchWindow = useCallback(
    (win: CapturedWindow, kind: "speech" | "answer") => {
      if (inFlightPromisesRef.current.size >= MAX_IN_FLIGHT_WINDOWS) {
        lostWindowsRef.current += 1;
        return;
      }

      const priorList =
        kind === "speech"
          ? speechWindowsRef.current
          : answerWindowsRef.current;
      const recentTranscript = priorList
        .slice(-2)
        .map((w) => w.transcript)
        .filter(Boolean)
        .join(" ")
        .slice(-1800);

      const p = postWindow(
        {
          audioBase64: win.audioBase64,
          frameStripBase64: win.frameStripBase64,
          motionSummary: win.motionSummary,
          startSec: win.startSec,
          endSec: win.endSec,
          phase: kind,
          topic: config.topic,
          wordOfDay: config.wordOfDay,
          scenarioId: config.scenarioId,
          activeTwist:
            kind === "speech" ? activeTwistTextRef.current : undefined,
          recentTranscript,
          audienceProfile: config.audienceProfile,
        },
        WINDOW_TIMEOUT_MS
      )
        .then((res) => {
          if (!mountedRef.current) return;

          if (res.fallback) {
            lostWindowsRef.current += 1;
          }

          if (kind === "speech") {
            speechWindowsRef.current.push(res);

            // Always keep transcripts, fillers, and wordOfDayUses even if out of order
            if (res.transcript) {
              totalWordsRef.current += countWords(res.transcript);
            }
            if (res.fillers.length > 0) {
              fillersRef.current.push(...res.fillers);
              setLiveFillersCount((prev) =>
                Math.max(prev, fillersRef.current.length)
              );
              setRecentFillerWords((prev) =>
                [...prev, ...res.fillers.map((f) => f.word.toLowerCase())].slice(
                  -4
                )
              );
            }
            if (res.wordOfDayUses > 0) {
              const prev = wordUsesRef.current;
              wordUsesRef.current += res.wordOfDayUses;
              setLiveWordUses(wordUsesRef.current);
              if (prev === 0 && config.sounds) {
                sfx.playWordOfDayChime();
              }
            }

            if (res.bodyAct && res.bodyAct !== "none") {
              setLastBodyAct(res.bodyAct);
            }
            setLastEyeContact(res.eyeContact);

            // Ignore out-of-order reactions for older clips
            if (
              res.endSec >= latestReactionEndSecRef.current &&
              phaseRef.current === "speaking"
            ) {
              latestReactionEndSecRef.current = res.endSec;
              if (res.jokeLanded && config.sounds) {
                sfx.playChuckle();
              }
              setAudience((prev) => {
                const next = applyReactions(prev, res.reactions, {
                  nowMs: performance.now(),
                  timeSec: res.endSec,
                  jokeLanded: res.jokeLanded,
                  bodyAct: res.bodyAct,
                });
                audienceRef.current = next;
                return next;
              });
            }
          } else {
            answerWindowsRef.current.push(res);
          }
        })
        .catch(() => {
          lostWindowsRef.current += 1;
        })
        .finally(() => {
          inFlightPromisesRef.current.delete(p);
        });

      inFlightPromisesRef.current.add(p);
    },
    [
      config.audienceProfile,
      config.scenarioId,
      config.sounds,
      config.topic,
      config.wordOfDay,
    ]
  );

  // Start speaking phase right after countdown hits 0
  const beginSpeaking = useCallback(() => {
    const cap = captureRef.current;
    if (!cap) return;

    // Reset speech state
    speechWindowsRef.current = [];
    answerWindowsRef.current = [];
    fillersRef.current = [];
    realtimeFillersCountRef.current = 0;
    realtimeWordsRef.current = 0;
    totalWordsRef.current = 0;
    wordUsesRef.current = 0;
    historyRef.current = [];
    lastHistorySecRef.current = -1;
    latestReactionEndSecRef.current = -1;
    lostWindowsRef.current = 0;
    prevLightRef.current = "none";
    curveballShownRef.current = false;
    curveballTimeSecRef.current = undefined;
    activeTwistTextRef.current = undefined;
    prefetchedCurveballRef.current = null;

    setActiveCurveball(null);
    setLiveWpm(0);
    setLivePauseSec(0);
    setLivePauseCount(0);
    setLiveLongestPauseSec(0);
    setLiveFillersCount(0);
    setRecentFillerWords([]);
    setLiveWordUses(0);
    setLiveVocalRangeDb(0);
    setLastBodyAct("none");
    setLastEyeContact(true);
    setElapsedSec(0);
    setTimerSec(0);
    setTimerLight("none");

    const freshAudience = initialAudience(performance.now());
    audienceRef.current = freshAudience;
    setAudience(freshAudience);

    // Lesson 4: Seed noise floor from countdown ambient readings
    void cap.resumeAudio();
    cap.seedNoiseFloor();
    cap.startPhase(true, (win) => dispatchWindow(win, "speech"));

    if (config.sounds) {
      sfx.startMurmur(roomEnergy(freshAudience));
    }

    // Pre-fetch curveball if enabled
    if (config.curveball) {
      curveballTriggerSecRef.current = curveballAt(config.presetId);
      void fetchCurveball({
        topic: config.topic,
        cameraOn: cap.hasVideo(),
        scenarioId: config.scenarioId,
      })
        .then((cb) => {
          prefetchedCurveballRef.current = cb;
        })
        .catch(() => {
          // Non-fatal: skip curveball if fetch fails
        });
    } else {
      curveballTriggerSecRef.current = null;
    }

    // Optional Gemini 3.8 Live Stage Watcher (falls back cleanly within 5s)
    if (config.liveRoom && mode === "gemini") {
      setLiveStatus("connecting");
      const live = new LiveSession();
      liveSessionRef.current = live;

      void live
        .connect(
          {
            mode: "stage",
            topic: config.topic,
            audienceProfile: config.audienceProfile,
          },
          {
            onStageReaction: (payload) => {
              if (phaseRef.current !== "speaking") return;
              if (payload.bodyAct && payload.bodyAct !== "none") {
                setLastBodyAct(payload.bodyAct);
              }
              if (payload.jokeLanded && config.sounds) {
                sfx.playChuckle();
              }
              setAudience((prev) => {
                const next = applyReactions(prev, payload.reactions, {
                  nowMs: performance.now(),
                  timeSec: cap.getPhaseElapsedSec(),
                  jokeLanded: payload.jokeLanded,
                  bodyAct: payload.bodyAct,
                });
                audienceRef.current = next;
                return next;
              });
            },
            onInputCaption: (text) => {
              if (mountedRef.current) setLiveCaption(text.slice(-140));
            },
            onFallback: () => {
              if (mountedRef.current) setLiveStatus("fallback");
              cap.setPcmListener(null);
            },
            onClose: () => {
              if (mountedRef.current) setLiveStatus("fallback");
              cap.setPcmListener(null);
            },
          },
          { demoMode: false, timeoutMs: 5000 }
        )
        .then((ok) => {
          if (!mountedRef.current || phaseRef.current !== "speaking") {
            live.close();
            return;
          }
          if (ok) {
            setLiveStatus("connected");
            cap.setPcmListener((pcm) => live.sendAudioPcm(pcm));
            if (cap.hasVideo()) {
              liveVideoIntervalRef.current = window.setInterval(() => {
                const jpeg = cap.captureSingleJpegBase64(320, 240, 0.65);
                if (jpeg) live.sendVideoFrame(jpeg);
              }, 1000);
            }
          } else {
            setLiveStatus("fallback");
          }
        });
    } else {
      setLiveStatus("off");
    }

    setPhase("speaking");
  }, [
    config.audienceProfile,
    config.curveball,
    config.liveRoom,
    config.presetId,
    config.scenarioId,
    config.sounds,
    config.topic,
    dispatchWindow,
    mode,
  ]);

  // Phase 3: Countdown 3-2-1
  useEffect(() => {
    if (phase !== "countdown") return;
    setCountdownNum(3);

    const t1 = window.setTimeout(() => setCountdownNum(2), 1000);
    const t2 = window.setTimeout(() => setCountdownNum(1), 2000);
    const t3 = window.setTimeout(() => {
      if (phaseRef.current === "countdown") {
        beginSpeaking();
      }
    }, 3000);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [phase, beginSpeaking]);

  // Finalize session & invoke onComplete
  const finalizeSession = useCallback(
    async (skippedQna: boolean) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setPhase("finishing");
      stopSpeaking();
      sfx.stopMurmur();
      stopLive();

      const cap = captureRef.current;

      // Wait briefly (up to 1.5s) for any in-flight answer windows
      if (inFlightPromisesRef.current.size > 0) {
        await Promise.race([
          Promise.allSettled(Array.from(inFlightPromisesRef.current)),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
        ]);
      }

      const replayBlob = cap ? await cap.stopRecording() : null;
      const replayUrl = replayBlob ? URL.createObjectURL(replayBlob) : null;
      cap?.close();
      captureRef.current = null;

      const summary = speechSummaryRef.current ?? {
        durationSec: 0,
        speakingSec: 0,
        pauses: [],
        vocalDynamicRangeDb: 0,
      };

      const sortedSpeech = [...speechWindowsRef.current].sort(
        (a, b) => a.startSec - b.startSec
      );
      const sortedAnswers = [...answerWindowsRef.current].sort(
        (a, b) => a.startSec - b.startSec
      );
      const sortedFillers = [...fillersRef.current].sort(
        (a, b) => a.timeSec - b.timeSec
      );

      const finalWords = sortedSpeech.reduce(
        (sum, w) => sum + countWords(w.transcript),
        0
      );
      const finalWpm = wordsPerMinute(finalWords, summary.speakingSec);

      const windowAnswerTx = sortedAnswers
        .map((w) => w.transcript)
        .filter(Boolean)
        .join(" ")
        .trim();
      const liveAnswerTx = hotseatTranscriptRef.current.join(" ").trim();
      const combinedAnswerTx = windowAnswerTx || liveAnswerTx || undefined;

      // Lesson 18: Skipped Q&A clears question so /api/evaluate never grades Q&A
      const finalQuestion = skippedQna
        ? undefined
        : questionRef.current ?? undefined;

      const result: SessionResult = {
        config: {
          ...config,
          camera: hasVideo,
        },
        durationSec: summary.durationSec,
        timerSec: Math.round(speechTimerSecRef.current * 100) / 100,
        speakingSec: summary.speakingSec,
        speechWindows: sortedSpeech,
        answerWindows: skippedQna ? [] : sortedAnswers,
        fillers: sortedFillers,
        pauses: summary.pauses,
        wpm: finalWpm,
        vocalDynamicRangeDb: summary.vocalDynamicRangeDb,
        history: historyRef.current,
        curveball: curveballShownRef.current
          ? prefetchedCurveballRef.current ?? undefined
          : undefined,
        curveballTimeSec: curveballTimeSecRef.current,
        question: finalQuestion,
        answerTranscript: skippedQna ? undefined : combinedAnswerTx,
        replayUrl,
        speechWavBase64: summary.speechWavBase64,
        lostWindows: lostWindowsRef.current,
        source: mode,
      };

      onComplete(result);
    },
    [config, hasVideo, mode, onComplete, stopLive]
  );

  // End main speech -> wrapping (2.4s applause + wait up to 12s for in-flight windows)
  const endSpeech = useCallback(async () => {
    if (phaseRef.current !== "speaking") return;
    setPhase("wrapping");
    stopSpeaking();
    stopLive();
    sfx.stopMurmur();

    const cap = captureRef.current;
    const summary = cap
      ? cap.endPhase()
      : {
          durationSec: elapsedSec,
          speakingSec: 0,
          pauses: [],
          vocalDynamicRangeDb: 0,
        };
    speechSummaryRef.current = summary;
    speechTimerSecRef.current = summary.durationSec * speed;

    // Trigger quick applause sound and move directly on without a long wrapping stall
    setAudience((prev) => {
      const next = applause(prev, performance.now(), 2500);
      audienceRef.current = next;
      return next;
    });
    if (config.sounds) {
      sfx.playApplause(APPLAUSE_MS / 1000);
    }

    if (inFlightPromisesRef.current.size > 0) {
      await Promise.race([
        Promise.allSettled(Array.from(inFlightPromisesRef.current)),
        new Promise<void>((resolve) => window.setTimeout(resolve, MAX_WRAP_WAIT_MS)),
      ]);
    }
    if (!mountedRef.current) return;

    if (!config.qna) {
      await finalizeSession(true);
      return;
    }

    // Fetch raised-hand question
    const sortedSpeech = [...speechWindowsRef.current].sort(
      (a, b) => a.startSec - b.startSec
    );
    const fullTranscript = sortedSpeech
      .map((w) => w.transcript)
      .filter(Boolean)
      .join(" ");

    const att = audienceRef.current.listeners;
    try {
      const q = await fetchQuestion({
        topic: config.topic,
        transcript: fullTranscript,
        finalAttention: {
          tan: att.tan.attention,
          mei: att.mei.attention,
          rose: att.rose.attention,
        },
        scenarioId: config.scenarioId,
        audienceProfile: config.audienceProfile,
      });

      if (!mountedRef.current) return;
      questionRef.current = q;
      setQuestion(q);
      setAudience((prev) => {
        const next = raiseHand(prev, q.personaId, performance.now(), 60000);
        audienceRef.current = next;
        return next;
      });
      setPhase("question");
    } catch {
      // Graceful fallback if question endpoint fails
      await finalizeSession(true);
    }
  }, [
    config.audienceProfile,
    config.qna,
    config.scenarioId,
    config.sounds,
    config.topic,
    elapsedSec,
    finalizeSession,
    speed,
    stopLive,
  ]);

  // Speak the question in the persona's voice
  const speakQuestionAloud = useCallback(
    (q: QuestionModel) => {
      if (!config.sounds) return;
      const meta = personaMeta[q.personaId];
      void speak(q.question, {
        voice: meta.voice,
        style: meta.ttsStyle,
        fallbackPitch: meta.fallbackPitch,
        fallbackRate: meta.fallbackRate,
        onStart: () => {
          if (mountedRef.current) setSpeakingPersonaId(q.personaId);
        },
        onEnd: () => {
          if (mountedRef.current) setSpeakingPersonaId(null);
        },
      });
    },
    [config.sounds, personaMeta]
  );

  // Auto-speak question when entering question phase
  useEffect(() => {
    if (phase !== "question" || !question) return;
    speakQuestionAloud(question);
    return () => {
      stopSpeaking();
      setSpeakingPersonaId(null);
    };
  }, [phase, question, speakQuestionAloud]);

  // Start Q&A answering phase (60s or Live Hot-Seat)
  const startAnswering = useCallback(() => {
    const q = questionRef.current;
    const cap = captureRef.current;
    if (!q || !cap) return;

    stopSpeaking();
    setSpeakingPersonaId(null);
    setAnswerRemainingSec(ANSWER_LIMIT_SEC);
    setLiveCaption("");
    hotseatTranscriptRef.current = [];

    cap.startPhase(false, (win) => dispatchWindow(win, "answer"));

    if (config.liveRoom && mode === "gemini") {
      setLiveStatus("connecting");
      const live = new LiveSession();
      liveSessionRef.current = live;

      const speechTranscript = [...speechWindowsRef.current]
        .sort((a, b) => a.startSec - b.startSec)
        .map((w) => w.transcript)
        .filter(Boolean)
        .join(" ")
        .slice(0, 10000);

      void live
        .connect(
          {
            mode: "hotseat",
            personaId: q.personaId,
            topic: config.topic,
            transcript: speechTranscript,
            openingQuestion: q.question,
            audienceProfile: config.audienceProfile,
          },
          {
            onInputCaption: (text) => {
              hotseatTranscriptRef.current.push(text);
              if (mountedRef.current) setLiveCaption(`You: ${text.slice(-120)}`);
            },
            onOutputCaption: (text) => {
              if (mountedRef.current) {
                setLiveCaption(
                  `${personaMeta[q.personaId].name}: ${text.slice(-120)}`
                );
              }
            },
            onSpeakingChange: (sp) => {
              if (mountedRef.current) {
                setSpeakingPersonaId(sp ? q.personaId : null);
              }
            },
            onInteractionStatus: (status) => {
              if (mountedRef.current) {
                setLiveThinking(status === "IN_PROGRESS");
              }
            },
            onFallback: () => {
              if (mountedRef.current) setLiveStatus("fallback");
              cap.setPcmListener(null);
            },
            onClose: () => {
              if (mountedRef.current) setLiveStatus("fallback");
              cap.setPcmListener(null);
            },
          },
          { demoMode: false, timeoutMs: 5000 }
        )
        .then((ok) => {
          if (!mountedRef.current || phaseRef.current !== "answering") {
            live.close();
            return;
          }
          if (ok) {
            setLiveStatus("connected");
            cap.setPcmListener((pcm) => live.sendAudioPcm(pcm));
            if (cap.hasVideo()) {
              liveVideoIntervalRef.current = window.setInterval(() => {
                const jpeg = cap.captureSingleJpegBase64(320, 240, 0.65);
                if (jpeg) live.sendVideoFrame(jpeg);
              }, 1000);
            }
          } else {
            setLiveStatus("fallback");
          }
        });
    }

    setPhase("answering");
  }, [
    config.audienceProfile,
    config.liveRoom,
    config.topic,
    dispatchWindow,
    mode,
    personaMeta,
  ]);

  const finishAnswer = useCallback(async () => {
    if (phaseRef.current !== "answering") return;
    captureRef.current?.endPhase();
    await finalizeSession(false);
  }, [finalizeSession]);

  // Real-time browser SpeechRecognition for sub-second filler counter & early WPM
  useEffect(() => {
    if (phase !== "speaking" || typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{
            isFinal: boolean;
            0: { transcript: string };
          }>;
        }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{
            isFinal: boolean;
            0: { transcript: string };
          }>;
        }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;

    let active = true;
    let finalFillerWords: string[] = [];
    let finalWordCount = 0;

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";

    rec.onresult = (ev) => {
      if (!active) return;
      let interimText = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const result = ev.results[i];
        const text = result?.[0]?.transcript ?? "";
        if (result.isFinal) {
          finalWordCount += countWords(text);
          const found = countAllFillers(text);
          if (found.words.length > 0) {
            finalFillerWords = [...finalFillerWords, ...found.words];
          }
        } else {
          interimText += ` ${text}`;
        }
      }

      const interimFound = countAllFillers(interimText);
      const totalRealtimeFillers =
        finalFillerWords.length + interimFound.words.length;
      realtimeFillersCountRef.current = totalRealtimeFillers;
      realtimeWordsRef.current = finalWordCount + countWords(interimText);

      const combinedCount = Math.max(
        fillersRef.current.length,
        totalRealtimeFillers
      );
      setLiveFillersCount(combinedCount);

      const allLiveWords = [...finalFillerWords, ...interimFound.words];
      if (allLiveWords.length > 0) {
        setRecentFillerWords(allLiveWords.slice(-4));
      }
    };

    rec.onerror = () => {
      // Non-fatal: Gemini 6s audio windows still count fillers accurately
    };

    rec.onend = () => {
      if (active && phaseRef.current === "speaking") {
        try {
          rec.start();
        } catch {
          // Ignore restart race
        }
      }
    };

    try {
      rec.start();
    } catch {
      // Ignore if SpeechRecognition cannot start
    }

    return () => {
      active = false;
      try {
        rec.stop();
      } catch {
        // Ignore
      }
    };
  }, [phase]);

  // rAF loop during speaking and answering
  useEffect(() => {
    if (phase !== "speaking" && phase !== "answering") return;

    let rafId = 0;
    let lastTickMs = performance.now();

    const frame = (nowMs: number) => {
      const cap = captureRef.current;
      if (!cap || !mountedRef.current) return;

      const curElapsed = cap.getPhaseElapsedSec();
      setAudioLevel(cap.getAudioLevel());
      const motion = cap.getMotionState();
      setMotionEnergy(motion.motionEnergy);
      setLeanInActive(motion.leanIn);

      if (phase === "speaking") {
        const curTimer = curElapsed * speed;
        setElapsedSec(curElapsed);
        setTimerSec(curTimer);

        // Timing lamp transitions
        const nextLight = lightAt(curTimer, config.presetId);
        if (nextLight !== prevLightRef.current) {
          const prev = prevLightRef.current;
          prevLightRef.current = nextLight;
          setTimerLight(nextLight);
          if (config.sounds) {
            if (nextLight === "red") {
              sfx.playEndBell();
            } else if (nextLight === "overtime") {
              sfx.playOvertimeBell();
            } else if (nextLight !== "none" && prev !== nextLight) {
              sfx.playCardChange();
            }
          }
        }

        // Trigger curveball once when timerSec reaches curveballAt()
        if (
          !curveballShownRef.current &&
          curveballTriggerSecRef.current !== null &&
          prefetchedCurveballRef.current &&
          curTimer >= curveballTriggerSecRef.current
        ) {
          const cb = prefetchedCurveballRef.current;
          curveballShownRef.current = true;
          curveballTimeSecRef.current = Math.round(curElapsed * 100) / 100;
          activeTwistTextRef.current = cb.text;
          setActiveCurveball(cb);
          if (config.sounds) {
            sfx.playCurveballWhoosh();
            void speak(cb.text, {
              voice: EVALUATOR_VOICE,
              style: "urgent, playful live game-show producer",
              fast: true,
            });
          }
        }

        // Tick audience state machine at ~4 Hz
        const dtMs = nowMs - lastTickMs;
        if (dtMs >= 220) {
          lastTickMs = nowMs;
          const dtSec = Math.min(1, dtMs / 1000);
          const speakingSec = cap.getSpeakingSec();
          const effectiveWords = Math.max(
            totalWordsRef.current,
            realtimeWordsRef.current
          );
          const curWpm = wordsPerMinute(effectiveWords, speakingSec);
          const curPause = cap.getCurrentPauseSec();
          const closedPause = cap.consumeRecentPauseSec();
          const recordedPauses = cap.getPauses();
          const vocalRange = cap.getVocalDynamicRangeDb();

          const fillersLast10 = fillersRef.current.filter(
            (f) => f.timeSec >= curElapsed - 10
          ).length;

          setLiveWpm(curWpm);
          setLivePauseSec(curPause);
          setLivePauseCount(recordedPauses.length);
          const longestRecorded = recordedPauses.reduce(
            (max, p) => Math.max(max, p.durationSec),
            0
          );
          setLiveLongestPauseSec(Math.max(longestRecorded, curPause));
          setLiveVocalRangeDb(vocalRange);

          setAudience((prev) => {
            const next = tick(prev, {
              nowMs,
              elapsedSec: curElapsed,
              wpm: curWpm,
              currentPauseSec: curPause,
              recentPauseSec: closedPause,
              recentPeakDb: cap.getRecentPeakDb(),
              speakingDb: cap.getSpeakingDb(),
              fillersInLast10s: fillersLast10,
              cameraOn: cap.hasVideo(),
              motionEnergy: motion.motionEnergy,
              frozenSec: motion.frozenSec,
              leanIn: motion.leanIn,
              dtSec,
            });
            audienceRef.current = next;
            if (config.sounds) {
              sfx.setRoomEnergy(roomEnergy(next));
            }
            return next;
          });

          // Record 1Hz AttentionSnapshot history
          const wholeSec = Math.floor(curElapsed);
          if (wholeSec > lastHistorySecRef.current) {
            lastHistorySecRef.current = wholeSec;
            const l = audienceRef.current.listeners;
            const vocalDb = cap.getSpeakingDb();
            historyRef.current.push({
              timeSec: wholeSec,
              tan: Math.round(l.tan.attention),
              mei: Math.round(l.mei.attention),
              rose: Math.round(l.rose.attention),
              ...(vocalDb !== undefined
                ? { vocalDb: Math.round(vocalDb * 10) / 10 }
                : {}),
              ...(cap.hasVideo()
                ? { motionEnergy: Math.round(motion.motionEnergy * 1000) / 1000 }
                : {}),
            });
          }
        }
      } else if (phase === "answering") {
        const remaining = Math.max(0, ANSWER_LIMIT_SEC - curElapsed);
        setAnswerRemainingSec(remaining);
        if (remaining <= 0) {
          if (config.sounds) {
            sfx.playEndBell();
          }
          void finishAnswer();
          return;
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    phase,
    speed,
    config.presetId,
    config.sounds,
    finishAnswer,
  ]);

  // Enter key shortcut to end speech or finish answer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "BUTTON" ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA")
      ) {
        return;
      }
      if (phaseRef.current === "speaking") {
        e.preventDefault();
        void endSpeech();
      } else if (phaseRef.current === "answering") {
        e.preventDefault();
        void finishAnswer();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [endSpeech, finishAnswer]);

  // Build AudienceRow seat props
  const nowMs = performance.now();
  const currentRoomEnergy = roomEnergy(audience);
  const seats: AudienceSeatState[] = PERSONA_IDS.map((id) => {
    const listener = audience.listeners[id];
    const meta = personaMeta[id];
    const bubble = visibleBubble(listener, nowMs);
    return {
      personaId: id,
      name: meta.name,
      role: meta.role,
      attention: listener.attention,
      mood: listener.mood,
      pose: poseOf(listener, nowMs),
      bubble: bubble?.text,
      bubbleKey: bubble?.shownAtMs,
      bodyAct:
        bubble?.badge && bubble.badge !== listener.mood
          ? (bubble.badge as BodyAct)
          : undefined,
      speaking: speakingPersonaId === id,
      colorOverrides: meta.colors,
    };
  });

  const spotlightId =
    (phase === "question" || phase === "answering") && question
      ? question.personaId
      : null;

  const stageStyle = {
    "--energy": (currentRoomEnergy / 100).toFixed(2),
  } as CSSProperties;

  const handleBack = () => {
    stopSpeaking();
    sfx.stopMurmur();
    stopLive();
    captureRef.current?.close();
    captureRef.current = null;
    onBack();
  };

  if (phase === "denied") {
    return (
      <main className="stage-page" style={stageStyle}>
        <section className="stage-card stage-card--centered" role="alert">
          <p className="stage-eyebrow">Microphone Required</p>
          <h1 className="stage-heading">We can&apos;t hear the stage yet</h1>
          <p className="stage-subcopy">
            {deniedReason ||
              "Allow microphone access in your browser so Podium can listen to your speech and pace."}
          </p>
          <div className="stage-actions">
            <button
              type="button"
              className="stage-btn stage-btn--primary"
              onClick={() => {
                setOpenAttempt((n) => n + 1);
                setPhase("opening");
              }}
            >
              Try again
            </button>
            <button
              type="button"
              className="stage-btn stage-btn--ghost"
              onClick={handleBack}
            >
              Back to setup
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main
      className={`stage-page stage-page--${phase}`}
      style={stageStyle}
      data-phase={phase}
    >
      {/* Top HUD Bar */}
      <header className="stage-topbar">
        <div className="stage-topbar__left">
          <button
            type="button"
            className="stage-back-btn"
            onClick={handleBack}
            disabled={phase === "finishing"}
          >
            ← Setup
          </button>
          <div className="stage-room-badge">
            <ScenarioIcon
              scenarioId={config.scenarioId}
              className="stage-room-badge__icon"
            />
            <span className="stage-room-badge__name">
              {config.audienceProfile?.room ?? scenario.name}
            </span>
            {mode === "demo" && (
              <span className="stage-pill stage-pill--muted">Demo</span>
            )}
            {liveStatus === "connected" && (
              <span className="stage-pill stage-pill--live">Live Room</span>
            )}
          </div>
        </div>

        <div className="stage-topbar__right">
          {phase === "speaking" && (
            <button
              type="button"
              className="stage-btn stage-btn--end"
              onClick={() => void endSpeech()}
            >
              End speech
              <kbd className="stage-kbd">Enter</kbd>
            </button>
          )}

          {phase === "answering" && (
            <button
              type="button"
              className="stage-btn stage-btn--end"
              onClick={() => void finishAnswer()}
            >
              Finish answer
              <kbd className="stage-kbd">Enter</kbd>
            </button>
          )}
        </div>
      </header>

      {/* Topic & Curveball Strip */}
      <section className="stage-prompt-bar" aria-label="Speaking prompt">
        <div className="stage-prompt-bar__topic">
          <span className="stage-prompt-bar__label">Topic</span>
          <p className="stage-prompt-bar__text">{config.topic}</p>
        </div>
        {config.wordOfDay && (
          <div
            className={`stage-word-chip${
              liveWordUses > 0 ? " stage-word-chip--hit" : ""
            }`}
          >
            <span className="stage-word-chip__label">
              {scenario.keyPhraseLabel}
            </span>
            <strong className="stage-word-chip__word">
              {config.wordOfDay}
            </strong>
            {liveWordUses > 0 && (
              <span className="stage-word-chip__count">×{liveWordUses}</span>
            )}
          </div>
        )}
      </section>

      {/* Mid-speech Curveball Banner */}
      {activeCurveball && phase === "speaking" && (
        <aside
          className={`stage-curveball stage-curveball--${activeCurveball.kind}`}
          role="status"
          aria-live="assertive"
        >
          <span className="stage-curveball__tag">
            {activeCurveball.kind === "physical"
              ? "Physical Curveball"
              : "Stage Curveball"}
          </span>
          <p className="stage-curveball__text">{activeCurveball.text}</p>
        </aside>
      )}

      {/* Large Timing Color Reminder Card */}
      <section
        className={`stage-color-card stage-color-card--${
          phase === "answering"
            ? answerRemainingSec <= 10
              ? "red"
              : answerRemainingSec <= 20
              ? "amber"
              : "green"
            : timerLight
        }`}
        aria-label="Timing color reminder"
        aria-live="polite"
      >
        <div className="stage-color-card__left">
          <span
            className={`stage-color-card__swatch stage-color-card__swatch--${
              phase === "answering"
                ? answerRemainingSec <= 10
                  ? "red"
                  : answerRemainingSec <= 20
                  ? "amber"
                  : "green"
                : timerLight
            }`}
            aria-hidden="true"
          />
          <div className="stage-color-card__meta">
            <span className="stage-color-card__badge">
              {phase === "answering"
                ? answerRemainingSec <= 10
                  ? "Q&A — WRAP UP"
                  : "Q&A ANSWER"
                : TIMER_CARD_COPY[timerLight].badge}
            </span>
            <span className="stage-color-card__hint">
              {phase === "answering"
                ? "Bell rings when 60s ends"
                : TIMER_CARD_COPY[timerLight].hint}
            </span>
          </div>
        </div>

        <div className="stage-color-card__right">
          <strong className="stage-color-card__clock">
            {phase === "answering"
              ? formatClock(Math.ceil(answerRemainingSec))
              : formatClock(timerSec)}
          </strong>
          {phase !== "answering" && (
            <div className="stage-color-card__milestones">
              <span className="stage-ms stage-ms--green">
                G {formatClock(preset.greenSec)}
              </span>
              <span className="stage-ms stage-ms--amber">
                Y {formatClock(preset.amberSec)}
              </span>
              <span className="stage-ms stage-ms--red">
                R {formatClock(preset.redSec)} 🔔
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Main Theatre Hall: Audience Row */}
      <section className={`stage-hall stage-hall--${timerLight}`}>
        <AudienceRow
          seats={seats}
          spotlightPersonaId={spotlightId}
          dimOthers={spotlightId !== null}
        />

        {/* Phase Overlays */}
        {phase === "opening" && (
          <div className="stage-overlay" role="status">
            <div className="stage-card stage-card--centered">
              <p className="stage-eyebrow">Setting the Stage</p>
              <h2 className="stage-heading">Opening microphone…</h2>
              <p className="stage-subcopy">
                {config.camera
                  ? "Connecting your mic and webcam for live body-language cues."
                  : "Connecting your microphone for voice coaching."}
              </p>
            </div>
          </div>
        )}

        {phase === "intro" && (
          <div className="stage-overlay">
            <div className="stage-card stage-card--centered">
              <p className="stage-eyebrow">Your Topic</p>
              <h2 className="stage-heading">{config.topic}</h2>
              {config.wordOfDay && (
                <p className="stage-word-intro">
                  <strong>{scenario.keyPhraseLabel}:</strong>{" "}
                  <span>{config.wordOfDay}</span>
                  {config.wordMeaning ? ` — ${config.wordMeaning}` : ""}
                </p>
              )}
              <div className="stage-actions">
                <button
                  type="button"
                  className="stage-btn stage-btn--primary"
                  onClick={startCountdown}
                >
                  I&apos;m ready
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === "countdown" && (
          <div className="stage-overlay" role="status" aria-live="assertive">
            <div className="stage-countdown">
              <span className="stage-countdown__num" key={countdownNum}>
                {countdownNum}
              </span>
              <p className="stage-countdown__hint">
                Quiet for a beat — calibrating room mic…
              </p>
            </div>
          </div>
        )}

        {phase === "question" && question && (
          <div className="stage-overlay">
            <div className="stage-card stage-card--question">
              <p className="stage-eyebrow">
                Hand Raised — {personaMeta[question.personaId].name}
              </p>
              <blockquote className="stage-question-quote">
                “{stripVocalTags(question.question)}”
              </blockquote>
              <div className="stage-actions">
                <button
                  type="button"
                  className="stage-btn stage-btn--primary"
                  onClick={startAnswering}
                >
                  Answer (60s)
                </button>
                <button
                  type="button"
                  className="stage-btn stage-btn--secondary"
                  onClick={() => speakQuestionAloud(question)}
                >
                  Hear it again
                </button>
                <button
                  type="button"
                  className="stage-btn stage-btn--ghost"
                  onClick={() => void finalizeSession(true)}
                >
                  Skip to evaluation
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === "finishing" && (
          <div className="stage-overlay" role="status" aria-live="polite">
            <div className="stage-card stage-card--centered">
              <div className="stage-spinner" aria-hidden="true" />
              <p className="stage-eyebrow">Generating Report</p>
              <h2 className="stage-heading">Opening your evaluation report…</h2>
              <p className="stage-subcopy">
                Packaging your recording, timing, and audience notes.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Answering Q&A Banner */}
      {phase === "answering" && question && (
        <section className="stage-qna-banner" aria-label="Active question">
          <div className="stage-qna-banner__head">
            <span className="stage-eyebrow">
              Answering {personaMeta[question.personaId].name}
            </span>
            {liveThinking && (
              <span className="stage-pill stage-pill--live">Listening…</span>
            )}
          </div>
          <p className="stage-qna-banner__text">
            “{stripVocalTags(question.question)}”
          </p>
        </section>
      )}

      {/* Live Captions (when Live API produces captions) */}
      {liveCaption && (phase === "speaking" || phase === "answering") && (
        <div className="stage-caption-bar" aria-live="polite">
          {liveCaption}
        </div>
      )}

      {/* Stage Dock: Mirrored Self-View + Peripheral Meters */}
      <footer className="stage-dock">
        {/* Mirrored Self-View (Lesson 16: scaleX(-1) on live stage only) */}
        <div className="stage-selfview">
          {hasVideo ? (
            <div className="stage-selfview__frame">
              <video
                ref={bindVideoElement}
                className="stage-selfview__video"
                muted
                playsInline
                autoPlay
              />
              {(leanInActive || lastBodyAct !== "none") && (
                <span className="stage-selfview__tag">
                  {leanInActive
                    ? "Lean in"
                    : formatBodyActLabel(lastBodyAct)}
                </span>
              )}
            </div>
          ) : (
            <div className="stage-selfview__audio-only">
              <span className="stage-selfview__mic-dot" aria-hidden="true" />
              <span>Voice Only</span>
            </div>
          )}

          <div className="stage-bars">
            <div className="stage-bar">
              <span className="stage-bar__label">Mic</span>
              <div className="stage-bar__track">
                <div
                  className="stage-bar__fill stage-bar__fill--mic"
                  style={{ width: `${Math.round(audioLevel * 100)}%` }}
                />
              </div>
            </div>
            {hasVideo && (
              <div className="stage-bar">
                <span className="stage-bar__label">Gesture</span>
                <div className="stage-bar__track">
                  <div
                    className="stage-bar__fill stage-bar__fill--gesture"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(motionEnergy * 320)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
            {(audioDevices.length > 1 || (config.camera && videoDevices.length > 1)) && (
              <div className="stage-device-pickers">
                {audioDevices.length > 1 && (
                  <select
                    className="stage-device-select"
                    aria-label="Switch microphone"
                    value={selectedAudioId}
                    onChange={(e) => {
                      setSelectedAudioId(e.target.value);
                      if (phase === "intro" || phase === "opening") {
                        setOpenAttempt((n) => n + 1);
                        setPhase("opening");
                      }
                    }}
                  >
                    <option value="">Default Mic</option>
                    {audioDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Microphone ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
                {config.camera && videoDevices.length > 1 && (
                  <select
                    className="stage-device-select"
                    aria-label="Switch camera"
                    value={selectedVideoId}
                    onChange={(e) => {
                      setSelectedVideoId(e.target.value);
                      if (phase === "intro" || phase === "opening") {
                        setOpenAttempt((n) => n + 1);
                        setPhase("opening");
                      }
                    }}
                  >
                    <option value="">Default Camera</option>
                    {videoDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Peripheral Meters: Pace, Pause, Fillers, Key Phrase, Vocal Variety */}
        <div className="stage-meters" aria-label="Live delivery meters">
          <div className="stage-meter">
            <span className="stage-meter__label">Pace</span>
            <strong className="stage-meter__value">
              {liveWpm > 0 ? `${liveWpm}` : "—"}
            </strong>
            <span className="stage-meter__unit">WPM</span>
          </div>

          <div className="stage-meter">
            <span className="stage-meter__label">Pauses</span>
            <strong className="stage-meter__value">
              {livePauseSec >= 1
                ? `${livePauseSec.toFixed(1)}s`
                : `${livePauseCount}`}
            </strong>
            <span className="stage-meter__unit">
              {livePauseSec >= 1
                ? "pausing now"
                : liveLongestPauseSec >= 1.5
                ? `max ${liveLongestPauseSec.toFixed(1)}s`
                : "≥1.5s pauses"}
            </span>
          </div>

          <div className="stage-meter">
            <span className="stage-meter__label">Fillers</span>
            <strong className="stage-meter__value">{liveFillersCount}</strong>
            {recentFillerWords.length > 0 ? (
              <span className="stage-meter__chips">
                {recentFillerWords.slice(-3).join(" · ")}
              </span>
            ) : (
              <span className="stage-meter__unit">um, like, you know…</span>
            )}
          </div>

          <div className="stage-meter">
            <span className="stage-meter__label">
              {hasVideo ? "Presence" : "Key Phrase"}
            </span>
            <strong
              className={`stage-meter__value stage-meter__value--sm${
                hasVideo
                  ? lastEyeContact
                    ? " stage-meter__value--ok"
                    : " stage-meter__value--warn"
                  : liveWordUses > 0
                  ? " stage-meter__value--gold"
                  : ""
              }`}
            >
              {hasVideo
                ? leanInActive
                  ? "Lean in"
                  : lastBodyAct !== "none"
                  ? formatBodyActLabel(lastBodyAct)
                  : lastEyeContact
                  ? "Eye contact"
                  : "Look up"
                : liveWordUses > 0
                ? "Landed ✓"
                : "Pending"}
            </strong>
            <span className="stage-meter__unit">
              {hasVideo
                ? lastEyeContact
                  ? "looking at room"
                  : "check eye contact"
                : config.wordOfDay || "optional"}
            </span>
          </div>

          <div className="stage-meter">
            <span className="stage-meter__label">Vocal Variety</span>
            <strong className="stage-meter__value">
              {liveVocalRangeDb > 0 ? `${liveVocalRangeDb.toFixed(0)}` : "—"}
            </strong>
            <span className="stage-meter__unit">dB range</span>
          </div>
        </div>
      </footer>
    </main>
  );
}

export default StagePage;
