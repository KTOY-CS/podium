import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  VoiceActivity,
  concatInt16,
  downsample,
  encodeWav,
  floatToInt16,
  rms,
  toDb,
  wordsPerMinute,
} from "../../../shared/audio";
import { EVALUATOR_VOICE, PERSONAS, PERSONA_IDS } from "../../../shared/personas";
import {
  ahReport,
  findPeakAndCliffMoments,
  fullTranscript,
  pauseSummary,
  timerReport,
  wordReport,
} from "../../../shared/report";
import { getScenario } from "../../../shared/scenarios";
import type {
  AttentionSnapshot,
  BodyAct,
  EvaluateRequest,
  Evaluation,
  EvaluationNote,
  PersonaId,
  RetakeCompareModel,
  RetakeModel,
  WindowResult,
} from "../../../shared/schemas";
import {
  CRUTCH_FILLERS,
  SOUND_FILLERS,
  countAllFillers,
  countWords,
  isFormOf,
  stripVocalTags,
} from "../../../shared/text";
import { formatClock } from "../../../shared/timing";
import {
  postEvaluate,
  postRetake,
  postRetakeCompare,
  postWindow,
} from "../api";
import { JudgesPanel } from "../components/JudgesPanel";
import { speak, stopSpeaking } from "../lib/voice";
import type { PriorAttempt, SessionResult } from "../types";
import "./ReviewPage.css";

export interface ReviewPageProps {
  result: SessionResult;
  priorAttempt?: PriorAttempt | null;
  onPracticeAgain: () => void;
  onNewTopic: () => void;
  onEvaluationReady?: (score: number) => void;
}

const WAITING_LINES = [
  "Mr Tan is checking your evidence…",
  "Mei is replaying the funny bit…",
  "Auntie Rose is writing something kind…",
  "Matching every note to a real moment…",
] as const;

const POSITIVE_BODY_ACTS = new Set<BodyAct>([
  "open_arms",
  "finger_count",
  "lean_in",
  "dramatic_act_out",
  "nod_emphasis",
]);

const FILLER_WORD_SET = new Set<string>([
  ...SOUND_FILLERS,
  ...CRUTCH_FILLERS.filter((f) => !f.includes(" ")),
]);

const RETAKE_MAX_SEC = 30;

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function scoreTone(score: number): "good" | "mid" | "low" {
  if (score >= 75) return "good";
  if (score >= 55) return "mid";
  return "low";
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
      return "Acted out";
    case "nod_emphasis":
      return "Confident nod";
    case "reading_notes":
      return "Reading notes";
    case "crossed_arms":
      return "Crossed arms";
    case "touching_face":
      return "Touching face";
    case "off_frame":
      return "Off frame";
    default:
      return "";
  }
}

function noteKindLabel(kind: EvaluationNote["kind"]): string {
  switch (kind) {
    case "worked":
      return "What You Did Right";
    case "try":
      return "What Can Be Improved";
    case "close":
      return "Next-Speech Challenge";
  }
}

function buildSvgPolyline(
  points: readonly { x: number; y: number }[]
): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

function highlightTranscriptSegment(
  text: string,
  wordOfDay: string
): Array<{ text: string; kind: "plain" | "filler" | "wod" }> {
  if (!text) return [];
  const wodTrimmed = wordOfDay.trim();
  const wodSingle =
    wodTrimmed.length > 0 && !wodTrimmed.includes(" ") ? wodTrimmed : "";
  const parts = text.split(/(\s+)/);
  return parts.map((part) => {
    if (!part.trim()) return { text: part, kind: "plain" };
    const clean = part.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "");
    if (
      clean &&
      (FILLER_WORD_SET.has(clean) ||
        /^u+h+m+$|^e+r+m+$|^u+m+$|^u+h+$|^e+r+$|^a+h+$|^h+m{2,}$|^m{2,}$/.test(
          clean
        ))
    ) {
      return { text: part, kind: "filler" };
    }
    if (wodSingle && clean && isFormOf(clean, wodSingle)) {
      return { text: part, kind: "wod" };
    }
    return { text: part, kind: "plain" };
  });
}

interface RetakePanelProps {
  note: EvaluationNote;
  result: SessionResult;
}

function TakeTwoPanel({ note, result }: RetakePanelProps) {
  const [loadingSuggestion, setLoadingSuggestion] = useState(true);
  const [suggestion, setSuggestion] = useState<RetakeModel | null>(null);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);

  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [retakeTranscript, setRetakeTranscript] = useState<string | null>(null);
  const [retakeStats, setRetakeStats] = useState<{
    fillers: number;
    wpm: number;
    longestPauseSec: number;
  } | null>(null);
  const [comparison, setComparison] = useState<RetakeCompareModel | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Int16Array[]>([]);
  const vadRef = useRef<VoiceActivity | null>(null);
  const startedAtRef = useRef<number>(0);
  const tickTimerRef = useRef<number | null>(null);
  const autoStopRef = useRef<number | null>(null);

  // Match the original context window around this note
  const originalWindow = useMemo<WindowResult | null>(() => {
    if (result.speechWindows.length === 0) return null;
    if (note.timestampSec === null) return result.speechWindows[0] ?? null;
    return (
      result.speechWindows.find(
        (w) => note.timestampSec! >= w.startSec && note.timestampSec! <= w.endSec
      ) ??
      result.speechWindows.reduce((best, w) => {
        const dCur = Math.abs((w.startSec + w.endSec) / 2 - note.timestampSec!);
        const dBest = Math.abs(
          (best.startSec + best.endSec) / 2 - note.timestampSec!
        );
        return dCur < dBest ? w : best;
      })
    );
  }, [note.timestampSec, result.speechWindows]);

  const contextTranscript = useMemo(() => {
    if (originalWindow?.transcript.trim()) {
      const idx = result.speechWindows.indexOf(originalWindow);
      const slice = result.speechWindows.slice(Math.max(0, idx - 1), idx + 2);
      const joined = slice
        .map((w) => w.transcript.trim())
        .filter(Boolean)
        .join(" ");
      if (joined) return joined.slice(0, 2800);
    }
    const all = fullTranscript(result.speechWindows);
    return (all || note.quote || result.config.topic).slice(0, 2800);
  }, [note.quote, originalWindow, result.config.topic, result.speechWindows]);

  useEffect(() => {
    let cancelled = false;
    setLoadingSuggestion(true);
    setSuggestionError(null);

    postRetake({
      topic: result.config.topic,
      quote: note.quote.trim() || note.point,
      point: note.point,
      howTo: note.howTo || "Deliver this line with sharper phrasing and steady pace.",
      contextTranscript,
    })
      .then((data) => {
        if (!cancelled) {
          setSuggestion(data);
          setLoadingSuggestion(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSuggestionError(
            err instanceof Error ? err.message : "Could not load a rewrite right now."
          );
          setLoadingSuggestion(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [contextTranscript, note.howTo, note.point, note.quote, result.config.topic]);

  const cleanupRecorder = useCallback(() => {
    if (tickTimerRef.current !== null) {
      window.clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cleanupRecorder();
  }, [cleanupRecorder]);

  const stopRetake = useCallback(async () => {
    if (!recording) return;
    setRecording(false);
    const durationSec = Math.max(
      0.5,
      (performance.now() - startedAtRef.current) / 1000
    );
    const vad = vadRef.current;
    const chunks = chunksRef.current;
    cleanupRecorder();

    const pauses = vad ? vad.finish(durationSec * 1000) : [];
    const speakingSec = vad ? vad.getSpeakingSec() : durationSec;
    const longestPauseSec = pauses.reduce(
      (max, p) => Math.max(max, p.durationSec),
      0
    );

    const merged = concatInt16(chunks);
    if (merged.length < 8000) {
      setCompareError("Clip was too short — try speaking for at least 2 seconds.");
      return;
    }

    setComparing(true);
    setCompareError(null);

    try {
      const wavBytes = encodeWav(merged, 16000, 1);
      const audioBase64 = bytesToBase64(wavBytes);
      const winRes = await postWindow(
        {
          audioBase64,
          startSec: 0,
          endSec: Math.round(durationSec * 10) / 10,
          phase: "retake",
          topic: result.config.topic,
          wordOfDay: result.config.wordOfDay,
          scenarioId: result.config.scenarioId,
          recentTranscript: "",
          audienceProfile: result.config.audienceProfile,
        },
        15000
      );

      const transcriptText = winRes.transcript.trim();
      const fillerCount = Math.max(
        winRes.fillers.length,
        countAllFillers(transcriptText).total
      );
      const retakeWords = countWords(transcriptText);
      const retakeWpm = wordsPerMinute(
        retakeWords,
        Math.max(speakingSec, durationSec)
      );
      const roundedLongest = Math.round(longestPauseSec * 10) / 10;

      setRetakeTranscript(transcriptText || "(No speech detected)");
      setRetakeStats({
        fillers: fillerCount,
        wpm: retakeWpm,
        longestPauseSec: roundedLongest,
      });

      const origTranscript =
        originalWindow?.transcript.trim() || note.quote || contextTranscript;
      const origFillers = originalWindow
        ? originalWindow.fillers.length
        : result.fillers.length;
      const origPauses = pauseSummary(result.pauses);

      const cmp = await postRetakeCompare({
        original: {
          transcript: origTranscript,
          fillers: origFillers,
          wpm: result.wpm,
          longestPauseSec: origPauses.longestSec,
        },
        retake: {
          transcript: transcriptText,
          fillers: fillerCount,
          wpm: retakeWpm,
          longestPauseSec: roundedLongest,
        },
      });
      setComparison(cmp);
    } catch (err) {
      setCompareError(
        err instanceof Error ? err.message : "Could not grade your retake."
      );
    } finally {
      setComparing(false);
    }
  }, [
    cleanupRecorder,
    contextTranscript,
    note.quote,
    originalWindow,
    recording,
    result.config.audienceProfile,
    result.config.scenarioId,
    result.config.topic,
    result.config.wordOfDay,
    result.fillers.length,
    result.pauses,
    result.wpm,
  ]);

  const stopRetakeRef = useRef(stopRetake);
  stopRetakeRef.current = stopRetake;

  const startRetake = useCallback(async () => {
    setCompareError(null);
    setComparison(null);
    setRetakeTranscript(null);
    setRetakeStats(null);
    setElapsedSec(0);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCompareError("Microphone recording is not available in this browser.");
      return;
    }

    try {
      // Lesson 3: keep noiseSuppression false so quiet fillers stay intact
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const win = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const Ctor = win.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) {
        cleanupRecorder();
        setCompareError("Web Audio is not supported in this browser.");
        return;
      }

      const ctx = new Ctor();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      processorRef.current = processor;

      chunksRef.current = [];
      const vad = new VoiceActivity();
      vadRef.current = vad;
      startedAtRef.current = performance.now();

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        const levelDb = toDb(rms(input));
        vad.update(levelDb, performance.now() - startedAtRef.current);
        const down = downsample(input, ctx.sampleRate, 16000);
        chunksRef.current.push(floatToInt16(down));
      };

      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      setRecording(true);
      tickTimerRef.current = window.setInterval(() => {
        const sec = Math.min(
          RETAKE_MAX_SEC,
          Math.floor((performance.now() - startedAtRef.current) / 1000)
        );
        setElapsedSec(sec);
      }, 250);

      autoStopRef.current = window.setTimeout(() => {
        void stopRetakeRef.current();
      }, RETAKE_MAX_SEC * 1000);
    } catch {
      cleanupRecorder();
      setCompareError("Microphone permission was denied or unavailable.");
    }
  }, [cleanupRecorder]);

  return (
    <div className="take-two">
      <div className="take-two__header">
        <span className="take-two__badge">Take Two</span>
        <span className="take-two__hint">Re-deliver just this moment (up to 30s)</span>
      </div>

      {loadingSuggestion ? (
        <p className="take-two__status">Drafting a sharper version of your line…</p>
      ) : suggestionError ? (
        <p className="take-two__error">{suggestionError}</p>
      ) : suggestion ? (
        <div className="take-two__suggestion">
          <p className="take-two__rewrite">&ldquo;{suggestion.betterVersion}&rdquo;</p>
          <p className="take-two__changed">{suggestion.whatChanged}</p>
        </div>
      ) : null}

      <div className="take-two__actions">
        {!recording ? (
          <button
            type="button"
            className="review-btn review-btn--accent"
            onClick={() => void startRetake()}
            disabled={comparing}
          >
            {comparing ? "Scoring retake…" : "Record 30s retake"}
          </button>
        ) : (
          <button
            type="button"
            className="review-btn review-btn--danger"
            onClick={() => void stopRetake()}
          >
            Stop retake ({formatClock(elapsedSec)} / 0:30)
          </button>
        )}
      </div>

      {compareError ? <p className="take-two__error">{compareError}</p> : null}

      {comparison && retakeStats ? (
        <div className="take-two__result">
          <p className="take-two__verdict">{comparison.verdict}</p>
          {retakeTranscript ? (
            <p className="take-two__transcript">&ldquo;{retakeTranscript}&rdquo;</p>
          ) : null}
          <div className="take-two__metrics">
            <span>Fillers: {retakeStats.fillers}</span>
            <span>Pace: {retakeStats.wpm > 0 ? `${retakeStats.wpm} WPM` : "—"}</span>
            <span>Longest pause: {retakeStats.longestPauseSec}s</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ReviewPage({
  result,
  priorAttempt = null,
  onPracticeAgain,
  onNewTopic,
  onEvaluationReady,
}: ReviewPageProps) {
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [evalLoading, setEvalLoading] = useState<boolean>(true);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [numbersOnly, setNumbersOnly] = useState<boolean>(false);
  const [retryToken, setRetryToken] = useState<number>(0);
  const [waitingIdx, setWaitingIdx] = useState<number>(0);
  const [evalWaitSec, setEvalWaitSec] = useState<number>(0);

  const [showPanel, setShowPanel] = useState<boolean>(false);
  const [speakingEval, setSpeakingEval] = useState<boolean>(false);

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [resolvedDurationSec, setResolvedDurationSec] = useState<number>(
    Math.max(result.durationSec, 1)
  );
  const [hoveredTimeSec, setHoveredTimeSec] = useState<number | null>(null);
  const [selectedNoteIdx, setSelectedNoteIdx] = useState<number | null>(null);
  const [openTakeTwoIdx, setOpenTakeTwoIdx] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fixingDurationRef = useRef<boolean>(false);
  const onEvaluationReadyRef = useRef(onEvaluationReady);
  onEvaluationReadyRef.current = onEvaluationReady;

  const scenario = useMemo(
    () => getScenario(result.config.scenarioId),
    [result.config.scenarioId]
  );

  // Deterministic Role Reports (Lesson 11 — always available offline / on error)
  const timer = useMemo(
    () => timerReport(result.timerSec, result.config.presetId),
    [result.timerSec, result.config.presetId]
  );
  const ah = useMemo(
    () => ahReport(result.speechWindows),
    [result.speechWindows]
  );
  const wod = useMemo(
    () => wordReport(result.config.wordOfDay, result.speechWindows),
    [result.config.wordOfDay, result.speechWindows]
  );
  const pauses = useMemo(() => pauseSummary(result.pauses), [result.pauses]);
  const deterministicHighlights = useMemo(
    () => findPeakAndCliffMoments(result.history, result.speechWindows),
    [result.history, result.speechWindows]
  );

  const peakMoment = evaluation?.peakMoment ?? deterministicHighlights.peakMoment;
  const cliffMoment =
    evaluation?.cliffMoment ?? deterministicHighlights.cliffMoment;

  // Build rich multi-type Replay Moments for one-click video jumping
  const replayMoments = useMemo(() => {
    const items: Array<{
      id: string;
      kind:
        | "peak"
        | "cliff"
        | "laugh"
        | "gesture"
        | "pause"
        | "filler"
        | "curveball"
        | "wod";
      tag: string;
      label: string;
      timeSec: number;
    }> = [];

    if (peakMoment) {
      items.push({
        id: "peak",
        kind: "peak",
        tag: `🔥 Peak Moment · ${formatClock(peakMoment.timeSec)} (+${peakMoment.delta})`,
        label: peakMoment.label,
        timeSec: peakMoment.timeSec,
      });
    }
    if (cliffMoment) {
      items.push({
        id: "cliff",
        kind: "cliff",
        tag: `📉 Lost the Room · ${formatClock(cliffMoment.timeSec)} (${cliffMoment.delta})`,
        label: cliffMoment.label,
        timeSec: cliffMoment.timeSec,
      });
    }

    const laughWin = result.speechWindows.find((w) => w.jokeLanded);
    if (laughWin) {
      items.push({
        id: "laugh",
        kind: "laugh",
        tag: `😂 Best Laugh · ${formatClock(laughWin.startSec)}`,
        label: laughWin.transcript.slice(0, 64) || "Audience laughed",
        timeSec: laughWin.startSec,
      });
    }

    const gestureWin = result.speechWindows.find((w) =>
      POSITIVE_BODY_ACTS.has(w.bodyAct)
    );
    if (gestureWin) {
      items.push({
        id: "gesture",
        kind: "gesture",
        tag: `🙌 ${formatBodyActLabel(gestureWin.bodyAct)} · ${formatClock(gestureWin.startSec)}`,
        label: gestureWin.bodyNote || "Strong physical presence on camera",
        timeSec: gestureWin.startSec,
      });
    }

    if (result.pauses.length > 0) {
      const longest = [...result.pauses].sort(
        (a, b) => b.durationSec - a.durationSec
      )[0];
      if (longest && longest.durationSec >= 1.5) {
        items.push({
          id: "pause",
          kind: "pause",
          tag: `⏱️ Longest Pause · ${formatClock(longest.startSec)} (${longest.durationSec.toFixed(1)}s)`,
          label:
            longest.durationSec >= 4
              ? "Long silence — room started drifting"
              : "Deliberate pause beat",
          timeSec: longest.startSec,
        });
      }
    }

    const fillerWin = [...result.speechWindows]
      .filter((w) => w.fillers.length > 0)
      .sort((a, b) => b.fillers.length - a.fillers.length)[0];
    if (fillerWin) {
      const sampleWords = Array.from(
        new Set(fillerWin.fillers.map((f) => f.word.toLowerCase()))
      )
        .slice(0, 3)
        .join(", ");
      items.push({
        id: "filler",
        kind: "filler",
        tag: `💬 Filler Cluster · ${formatClock(fillerWin.startSec)} (${fillerWin.fillers.length}×)`,
        label: `Caught: ${sampleWords}`,
        timeSec: fillerWin.startSec,
      });
    }

    if (result.curveball && result.curveballTimeSec !== undefined) {
      items.push({
        id: "curveball",
        kind: "curveball",
        tag: `⚡ Curveball · ${formatClock(result.curveballTimeSec)}`,
        label: result.curveball.text,
        timeSec: result.curveballTimeSec,
      });
    }

    const wodWin = result.speechWindows.find((w) => w.wordOfDayUses > 0);
    if (wodWin && result.config.wordOfDay) {
      items.push({
        id: "wod",
        kind: "wod",
        tag: `✨ ${scenario.keyPhraseLabel} · ${formatClock(wodWin.startSec)}`,
        label: `Wove in “${result.config.wordOfDay}”`,
        timeSec: wodWin.startSec,
      });
    }

    return items;
  }, [
    cliffMoment,
    peakMoment,
    result.config.wordOfDay,
    result.curveball,
    result.curveballTimeSec,
    result.pauses,
    result.speechWindows,
    scenario.keyPhraseLabel,
  ]);

  const finalAttention = useMemo<Record<PersonaId, number>>(() => {
    const last = result.history[result.history.length - 1];
    if (!last) return { tan: 55, mei: 55, rose: 65 };
    return {
      tan: Math.round(last.tan),
      mei: Math.round(last.mei),
      rose: Math.round(last.rose),
    };
  }, [result.history]);

  const personaMeta = useMemo(() => {
    const map = {} as Record<
      PersonaId,
      { name: string; role: string; lineColor: string }
    >;
    for (const id of PERSONA_IDS) {
      const base = PERSONAS[id];
      const custom = result.config.audienceProfile?.personas.find(
        (p) => p.slot === id
      );
      map[id] = {
        name: custom?.name ?? base.name,
        role: custom?.role ?? base.role,
        lineColor: base.lineColor,
      };
    }
    return map;
  }, [result.config.audienceProfile]);

  // Audio Blob URL fallback when camera is off
  const audioReplayUrl = useMemo(() => {
    if (result.config.camera && result.replayUrl) return null;
    if (!result.speechWavBase64) return null;
    try {
      const bytes = base64ToBytes(result.speechWavBase64);
      return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
    } catch {
      return null;
    }
  }, [result.config.camera, result.replayUrl, result.speechWavBase64]);

  useEffect(() => {
    return () => {
      if (audioReplayUrl) {
        URL.revokeObjectURL(audioReplayUrl);
      }
    };
  }, [audioReplayUrl]);

  // Rotate waiting lines while evaluation is in flight
  useEffect(() => {
    if (!evalLoading) return;
    setEvalWaitSec(0);
    const lineId = window.setInterval(() => {
      setWaitingIdx((prev) => (prev + 1) % WAITING_LINES.length);
    }, 2400);
    const secId = window.setInterval(() => {
      setEvalWaitSec((s) => s + 1);
    }, 1000);
    return () => {
      window.clearInterval(lineId);
      window.clearInterval(secId);
    };
  }, [evalLoading]);

  // Always land at the top of the Review page (Score + Toastmasters Report)
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, []);

  // Fetch evaluation on mount (or retry)
  useEffect(() => {
    let cancelled = false;
    setEvalLoading(true);
    setEvalError(null);

    const body: EvaluateRequest = {
      topic: result.config.topic,
      wordOfDay: result.config.wordOfDay,
      scenarioId: result.config.scenarioId,
      presetId: result.config.presetId,
      cameraOn: result.config.camera,
      durationSec: result.durationSec,
      timerSec: result.timerSec,
      speakingSec: result.speakingSec,
      wpm: result.wpm,
      vocalDynamicRangeDb: result.vocalDynamicRangeDb,
      windows: result.speechWindows.map((w) => ({
        startSec: w.startSec,
        endSec: w.endSec,
        transcript: w.transcript,
        fillers: w.fillers,
        wordOfDayUses: w.wordOfDayUses,
        bodyAct: w.bodyAct,
        bodyNote: w.bodyNote,
        eyeContact: w.eyeContact,
        jokeLanded: w.jokeLanded,
        reactions: w.reactions,
      })),
      pauses: result.pauses,
      history: result.history,
      curveball: result.curveball,
      question: result.question,
      answerTranscript: result.answerTranscript,
      speechWavBase64: result.speechWavBase64,
      audienceProfile: result.config.audienceProfile,
    };

    postEvaluate(body)
      .then((data) => {
        if (cancelled) return;
        setEvaluation(data);
        setEvalLoading(false);
        setNumbersOnly(false);
        setShowPanel(true);
        onEvaluationReadyRef.current?.(data.overallScore);
      })
      .catch((err) => {
        if (cancelled) return;
        setEvalError(
          err instanceof Error
            ? err.message
            : "Could not complete the AI evaluation right now."
        );
        setEvalLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [result, retryToken]);

  // Stop any TTS playback on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const effectiveDuration = Math.max(
    result.durationSec,
    resolvedDurationSec,
    1
  );

  // Lesson 15: WebM Replay Duration Fix
  const handleVideoLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!Number.isFinite(video.duration) || video.duration === Infinity) {
      fixingDurationRef.current = true;
      try {
        video.currentTime = 1e101;
      } catch {
        fixingDurationRef.current = false;
        setResolvedDurationSec(Math.max(result.durationSec, 1));
      }
    } else if (video.duration > 0) {
      setResolvedDurationSec(Math.max(video.duration, result.durationSec, 1));
    }
  }, [result.durationSec]);

  const handleVideoTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (fixingDurationRef.current) {
      fixingDurationRef.current = false;
      const fixedDur =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : result.durationSec;
      setResolvedDurationSec(Math.max(fixedDur, result.durationSec, 1));
      video.currentTime = 0;
      setCurrentTimeSec(0);
      return;
    }
    setCurrentTimeSec(video.currentTime);
  }, [result.durationSec]);

  const handleAudioTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTimeSec(audio.currentTime);
  }, []);

  const seekTo = useCallback(
    (sec: number, autoPlay: boolean) => {
      const clamped = Math.max(0, Math.min(effectiveDuration, sec));
      setCurrentTimeSec(clamped);
      const media = videoRef.current ?? audioRef.current;
      if (media) {
        try {
          media.currentTime = clamped;
          if (autoPlay) {
            void media.play().catch(() => {});
          }
        } catch {
          // Ignore seek errors before metadata loads
        }
      }
    },
    [effectiveDuration]
  );

  const handleToggleSpeakEval = useCallback(() => {
    if (speakingEval) {
      stopSpeaking();
      setSpeakingEval(false);
      return;
    }
    if (!evaluation) return;
    const parts: string[] = [evaluation.headline];
    const worked = evaluation.notes.filter((n) => n.kind === "worked");
    const improve = evaluation.notes.filter((n) => n.kind === "try");
    const challenge = evaluation.notes.filter((n) => n.kind === "close");

    if (worked.length > 0) {
      parts.push(
        `First, what you did right. ${worked
          .map((n) => `${n.point} ${n.howTo || ""}`.trim())
          .join(" <short pause> ")}`
      );
    }
    if (improve.length > 0) {
      parts.push(
        `Next, what you can improve. ${improve
          .map((n) => `${n.point} ${n.howTo || ""}`.trim())
          .join(" <short pause> ")}`
      );
    }
    if (challenge.length > 0) {
      parts.push(
        `Finally, your challenge for your next speech. ${challenge
          .map((n) => `${n.point} ${n.howTo || ""}`.trim())
          .join(" <short pause> ")}`
      );
    }
    const text = parts.join(" <short pause> ");
    void speak(text, {
      voice: EVALUATOR_VOICE,
      style: "supportive, articulate public speaking coach",
      onStart: () => setSpeakingEval(true),
      onEnd: () => setSpeakingEval(false),
    });
  }, [evaluation, speakingEval]);

  // SVG Timeline geometry
  const svgWidth = 800;
  const svgHeight = 250;
  const padLeft = 10;
  const padRight = 10;
  const plotW = svgWidth - padLeft - padRight;
  const chartTop = 14;
  const chartBottom = 180;
  const chartH = chartBottom - chartTop;

  const timeToX = useCallback(
    (t: number) =>
      padLeft + Math.max(0, Math.min(1, t / effectiveDuration)) * plotW,
    [effectiveDuration, plotW]
  );
  const pctToY = useCallback(
    (pct: number) =>
      chartBottom - (Math.max(0, Math.min(100, pct)) / 100) * chartH,
    [chartBottom, chartH]
  );

  const buildPersonaLine = useCallback(
    (history: readonly AttentionSnapshot[], id: PersonaId, maxDur: number) => {
      if (history.length === 0) return "";
      const pts = history.map((s) => ({
        x: padLeft + Math.max(0, Math.min(1, s.timeSec / maxDur)) * plotW,
        y: pctToY(s[id]),
      }));
      return buildSvgPolyline(pts);
    },
    [pctToY, plotW]
  );

  const vocalWavePath = useMemo(() => {
    const pts = result.history.filter(
      (s) => typeof s.vocalDb === "number" && Number.isFinite(s.vocalDb)
    );
    if (pts.length < 2) return "";
    const baseY = 224;
    const maxH = 34;
    const coords = pts.map((s) => {
      const db = s.vocalDb ?? -60;
      const norm = Math.max(0, Math.min(1, (db + 60) / 55));
      return { x: timeToX(s.timeSec), y: baseY - norm * maxH };
    });
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `M ${first.x.toFixed(1)} ${baseY} ${coords
      .map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ")} L ${last.x.toFixed(1)} ${baseY} Z`;
  }, [result.history, timeToX]);

  const handleTimelineClick = useCallback(
    (event: ReactMouseEvent<SVGSVGElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(
        0,
        Math.min(1, (event.clientX - rect.left) / rect.width)
      );
      const t = ratio * effectiveDuration;
      seekTo(t, true);
    },
    [effectiveDuration, seekTo]
  );

  const handleTimelineMove = useCallback(
    (event: ReactMouseEvent<SVGSVGElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(
        0,
        Math.min(1, (event.clientX - rect.left) / rect.width)
      );
      setHoveredTimeSec(ratio * effectiveDuration);
    },
    [effectiveDuration]
  );

  const handleTimelineKeyDown = useCallback(
    (event: ReactKeyboardEvent<SVGSVGElement>) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        seekTo(currentTimeSec - 5, false);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        seekTo(currentTimeSec + 5, false);
      }
    },
    [currentTimeSec, seekTo]
  );

  // Active window for "What the Room Was Secretly Thinking"
  const inspectedTimeSec = hoveredTimeSec ?? currentTimeSec;
  const inspectedWindow = useMemo<WindowResult | null>(() => {
    if (result.speechWindows.length === 0) return null;
    const direct = result.speechWindows.find(
      (w) => inspectedTimeSec >= w.startSec && inspectedTimeSec <= w.endSec
    );
    if (direct) return direct;
    return result.speechWindows.reduce((best, w) => {
      const dCur = Math.abs((w.startSec + w.endSec) / 2 - inspectedTimeSec);
      const dBest = Math.abs(
        (best.startSec + best.endSec) / 2 - inspectedTimeSec
      );
      return dCur < dBest ? w : best;
    });
  }, [inspectedTimeSec, result.speechWindows]);

  const priorDuration = useMemo(() => {
    if (!priorAttempt || priorAttempt.history.length === 0) return effectiveDuration;
    const last = priorAttempt.history[priorAttempt.history.length - 1];
    return Math.max(last.timeSec, effectiveDuration, 1);
  }, [effectiveDuration, priorAttempt]);

  const groundedNotesWithTime = useMemo(() => {
    if (!evaluation) return [];
    return evaluation.notes
      .map((note, idx) => ({ note, idx }))
      .filter((item) => item.note.timestampSec !== null);
  }, [evaluation]);

  const scoreRingRadius = 38;
  const scoreRingCirc = 2 * Math.PI * scoreRingRadius;
  const scoreValue = evaluation?.overallScore ?? 0;
  const scoreOffset =
    scoreRingCirc * (1 - Math.max(0, Math.min(100, scoreValue)) / 100);

  return (
    <div className="review-page">
      {showPanel && evaluation ? (
        <JudgesPanel
          evaluation={evaluation}
          audienceProfile={result.config.audienceProfile}
          finalAttention={finalAttention}
          soundsEnabled={result.config.sounds}
          onComplete={() => setShowPanel(false)}
        />
      ) : null}

      {/* Top Bar */}
      <header className="review-topbar">
        <div className="review-topbar__score-group">
          {evaluation ? (
            <div
              className={`review-dial review-dial--${scoreTone(evaluation.overallScore)}`}
              aria-label={`Overall score ${evaluation.overallScore} out of 100`}
            >
              <svg viewBox="0 0 92 92" aria-hidden="true">
                <circle
                  className="review-dial__track"
                  cx="46"
                  cy="46"
                  r={scoreRingRadius}
                />
                <circle
                  className="review-dial__progress"
                  cx="46"
                  cy="46"
                  r={scoreRingRadius}
                  strokeDasharray={scoreRingCirc}
                  strokeDashoffset={scoreOffset}
                />
              </svg>
              <div className="review-dial__text">
                <span className="review-dial__num">{evaluation.overallScore}</span>
                <span className="review-dial__sub">/100</span>
              </div>
            </div>
          ) : (
            <div className="review-dial review-dial--pending" aria-hidden="true">
              <div className="review-dial__text">
                <span className="review-dial__num">{evalLoading ? "…" : "—"}</span>
              </div>
            </div>
          )}

          <div className="review-topbar__summary">
            <div className="review-topbar__badges">
              <span className="review-pill">{scenario.name}</span>
              {priorAttempt && evaluation ? (
                <span className="review-pill review-pill--compare">
                  Last time: {priorAttempt.score} &rarr; Now:{" "}
                  {evaluation.overallScore}
                  {evaluation.overallScore !== priorAttempt.score ? (
                    <strong>
                      {" "}
                      ({evaluation.overallScore > priorAttempt.score ? "+" : ""}
                      {evaluation.overallScore - priorAttempt.score})
                    </strong>
                  ) : null}
                </span>
              ) : null}
            </div>
            <h1 className="review-topbar__headline">
              {evaluation
                ? evaluation.headline
                : evalLoading
                  ? WAITING_LINES[waitingIdx]
                  : "Session numbers & replay"}
            </h1>
            <p className="review-topbar__topic">{result.config.topic}</p>
          </div>
        </div>

        <div className="review-topbar__actions">
          {evaluation ? (
            <>
              <button
                type="button"
                className="review-btn review-btn--ghost"
                onClick={handleToggleSpeakEval}
              >
                {speakingEval ? "Stop" : "Hear the evaluation"}
              </button>
              <button
                type="button"
                className="review-btn review-btn--ghost"
                onClick={() => {
                  stopSpeaking();
                  setSpeakingEval(false);
                  setShowPanel(true);
                }}
              >
                Replay the panel
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="review-btn review-btn--primary"
            onClick={() => {
              stopSpeaking();
              onPracticeAgain();
            }}
          >
            Practise again
          </button>
          <button
            type="button"
            className="review-btn review-btn--ghost"
            onClick={() => {
              stopSpeaking();
              onNewTopic();
            }}
          >
            New topic
          </button>
        </div>
      </header>

      {/* Notices */}
      {result.source === "demo" ? (
        <div className="review-notice review-notice--demo" role="status">
          Demo Mode active — scripted audience reactions and coaching notes are
          shown because no Gemini API key is configured.
        </div>
      ) : null}

      {result.lostWindows > 0 ? (
        <div className="review-notice review-notice--warn" role="status">
          {result.lostWindows} short 6-second clip
          {result.lostWindows === 1 ? "" : "s"} timed out while you were
          speaking, so a few lines may be missing from the transcript.
        </div>
      ) : null}

      {/* Prominent Generating Report UI (same hero slot as Toastmasters Report) */}
      {evalLoading ? (
        <section
          className="review-card tm-generating"
          role="status"
          aria-live="polite"
        >
          <div className="tm-generating__top">
            <div className="tm-generating__spinner-wrap">
              <div className="review-spinner review-spinner--lg" aria-hidden="true" />
              <div>
                <p className="tm-generating__eyebrow">
                  Generating Your Evaluation Report · {evalWaitSec}s
                </p>
                <h2 className="tm-generating__title">
                  {waitingIdx === 0
                    ? `${personaMeta.tan.name} is reviewing your evidence & structure…`
                    : waitingIdx === 1
                    ? `${personaMeta.mei.name} is checking your energy & delivery…`
                    : waitingIdx === 2
                    ? `${personaMeta.rose.name} is writing your next-speech challenge…`
                    : "Verifying every quote against your recorded transcript…"}
                </h2>
                <p className="tm-generating__sub">
                  Hold tight — your full Toastmasters Commend · Recommend · Challenge
                  report will appear right here in a few seconds.
                </p>
              </div>
            </div>
          </div>

          <div className="tm-generating__bar" aria-hidden="true">
            <div className="tm-generating__bar-fill" />
          </div>

          <div className="tm-generating__steps">
            <span className="tm-gen-step tm-gen-step--done">
              ✓ Audio, timing &amp; fillers captured
            </span>
            <span
              className={`tm-gen-step ${
                evalWaitSec >= 3 ? "tm-gen-step--done" : "tm-gen-step--active"
              }`}
            >
              {evalWaitSec >= 3 ? "✓" : "●"} Reviewing transcript &amp; body cues
            </span>
            <span
              className={`tm-gen-step ${
                evalWaitSec >= 3 ? "tm-gen-step--active" : ""
              }`}
            >
              {evalWaitSec >= 3 ? "●" : "○"} Drafting Commend · Recommend · Challenge
            </span>
          </div>

          <div className="tm-report__columns" aria-hidden="true">
            <div className="tm-skeleton-col">
              <span className="tm-skeleton-head">1. What You Did Right</span>
              <div className="tm-skeleton-line tm-skeleton-line--wide" />
              <div className="tm-skeleton-line" />
              <div className="tm-skeleton-line tm-skeleton-line--short" />
            </div>
            <div className="tm-skeleton-col">
              <span className="tm-skeleton-head">2. What Can Be Improved</span>
              <div className="tm-skeleton-line tm-skeleton-line--wide" />
              <div className="tm-skeleton-line" />
              <div className="tm-skeleton-line tm-skeleton-line--short" />
            </div>
            <div className="tm-skeleton-col">
              <span className="tm-skeleton-head">3. Challenge Yourself Next Speech</span>
              <div className="tm-skeleton-line tm-skeleton-line--wide" />
              <div className="tm-skeleton-line" />
              <div className="tm-skeleton-line tm-skeleton-line--short" />
            </div>
          </div>
        </section>
      ) : evalError && !numbersOnly ? (
        <section className="review-card review-error-banner" role="alert">
          <div>
            <h2>Couldn&apos;t finish the AI evaluation</h2>
            <p>{evalError}</p>
          </div>
          <div className="review-error-banner__actions">
            <button
              type="button"
              className="review-btn review-btn--primary"
              onClick={() => setRetryToken((t) => t + 1)}
            >
              Try the evaluation again
            </button>
            <button
              type="button"
              className="review-btn review-btn--ghost"
              onClick={() => setNumbersOnly(true)}
            >
              Show my numbers without it
            </button>
          </div>
        </section>
      ) : null}

      {/* Full-Width Toastmasters Evaluation Report (Primary Focus — Top of Page) */}
      {evaluation ? (
        <section className="review-card tm-report tm-report--hero">
          <div className="review-card__head">
            <div>
              <h2>Toastmasters Evaluation Report</h2>
              <p className="tm-report__lead">{evaluation.headline}</p>
            </div>
            <span className="review-card__sub">
              Commend · Recommend · Challenge
            </span>
          </div>

          <div className="tm-report__columns">
            {(
              [
                {
                  kind: "worked" as const,
                  title: "1. What You Did Right",
                  subtitle: "Strengths that connected with the room",
                  icon: "✓",
                },
                {
                  kind: "try" as const,
                  title: "2. What Can Be Improved",
                  subtitle: "Concrete adjustments for stronger delivery",
                  icon: "↗",
                },
                {
                  kind: "close" as const,
                  title: "3. Challenge Yourself Next Speech",
                  subtitle: "Your stretch mission for next time on stage",
                  icon: "★",
                },
              ] as const
            ).map((section) => {
              const sectionNotes = evaluation.notes
                .map((note, idx) => ({ note, idx }))
                .filter((item) => item.note.kind === section.kind);
              if (sectionNotes.length === 0) return null;

              return (
                <div
                  key={section.kind}
                  className={`tm-section tm-section--${section.kind}`}
                >
                  <div className="tm-section__head">
                    <span
                      className={`tm-section__icon tm-section__icon--${section.kind}`}
                      aria-hidden="true"
                    >
                      {section.icon}
                    </span>
                    <div>
                      <h3 className="tm-section__title">{section.title}</h3>
                      <p className="tm-section__sub">{section.subtitle}</p>
                    </div>
                  </div>

                  <div className="notes-list">
                    {sectionNotes.map(({ note, idx }) => {
                      const isSelected = selectedNoteIdx === idx;
                      const isTakeTwoOpen = openTakeTwoIdx === idx;
                      return (
                        <article
                          key={`hero-note-${idx}`}
                          className={`note-card note-card--${note.kind}${
                            isSelected ? " note-card--selected" : ""
                          }`}
                        >
                          <div className="note-card__top">
                            <div className="note-card__badges">
                              <span className="note-card__num">{idx + 1}</span>
                              <span
                                className={`note-kind-pill note-kind-pill--${note.kind}`}
                              >
                                {noteKindLabel(note.kind)}
                              </span>
                            </div>
                            {note.timestampSec !== null ? (
                              <button
                                type="button"
                                className="seek-chip"
                                onClick={() => {
                                  setSelectedNoteIdx(idx);
                                  seekTo(
                                    Math.max(0, note.timestampSec! - 1),
                                    true
                                  );
                                }}
                              >
                                &#9654; {formatClock(note.timestampSec)}
                              </button>
                            ) : null}
                          </div>

                          {note.quote.trim() ? (
                            <blockquote className="note-card__quote">
                              &ldquo;{note.quote}&rdquo;
                            </blockquote>
                          ) : null}

                          <p className="note-card__point">{note.point}</p>
                          {note.howTo.trim() ? (
                            <p className="note-card__howto">
                              <strong>
                                {note.kind === "worked"
                                  ? "Why it worked:"
                                  : note.kind === "try"
                                  ? "Try this instead:"
                                  : "Next-speech goal:"}
                              </strong>{" "}
                              {note.howTo}
                            </p>
                          ) : null}

                          {note.kind === "try" ? (
                            <div className="note-card__footer">
                              <button
                                type="button"
                                className="review-btn review-btn--small"
                                onClick={() =>
                                  setOpenTakeTwoIdx(isTakeTwoOpen ? null : idx)
                                }
                              >
                                {isTakeTwoOpen
                                  ? "Close Take Two"
                                  : "Fix this moment"}
                              </button>
                            </div>
                          ) : null}

                          {isTakeTwoOpen ? (
                            <TakeTwoPanel note={note} result={result} />
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {evaluation.droppedClaims > 0 ? (
            <p className="dropped-claims-notice">
              Transparency note: {evaluation.droppedClaims} unverified quote
              {evaluation.droppedClaims === 1 ? "" : "s"} from the initial draft{" "}
              {evaluation.droppedClaims === 1 ? "was" : "were"} removed because{" "}
              {evaluation.droppedClaims === 1 ? "it" : "they"} did not match
              your recorded transcript.
            </p>
          ) : null}
        </section>
      ) : null}

      {/* Main Two-Column Desktop Layout */}
      <main className="review-grid">
        {/* Left Column: Replay, Timeline, Role Reports, Transcript */}
        <div className="review-col">
          {/* Replay Player */}
          <section className="review-card">
            <div className="review-card__head">
              <h2>Replay</h2>
              <span className="review-meta-time">
                {formatClock(currentTimeSec)} / {formatClock(effectiveDuration)}
              </span>
            </div>

            {result.config.camera && result.replayUrl ? (
              <div className="review-player-wrap">
                {/* Lesson 16: NEVER mirror replay video */}
                <video
                  ref={videoRef}
                  className="review-video"
                  src={result.replayUrl}
                  controls
                  playsInline
                  onLoadedMetadata={handleVideoLoadedMetadata}
                  onTimeUpdate={handleVideoTimeUpdate}
                />
              </div>
            ) : audioReplayUrl ? (
              <div className="review-audio-wrap">
                <p className="review-audio-wrap__hint">
                  Camera was off — listen back to your vocal delivery.
                </p>
                <audio
                  ref={audioRef}
                  className="review-audio"
                  src={audioReplayUrl}
                  controls
                  onTimeUpdate={handleAudioTimeUpdate}
                />
              </div>
            ) : (
              <p className="review-empty">
                No local media recording was captured for this session.
              </p>
            )}

            {/* Multi-Type Replay Moment Jumpers */}
            {replayMoments.length > 0 ? (
              <div className="review-highlights" aria-label="Jump to key moments">
                {replayMoments.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`highlight-chip highlight-chip--${m.kind}`}
                    onClick={() => seekTo(Math.max(0, m.timeSec - 1), true)}
                  >
                    <span className="highlight-chip__tag">{m.tag}</span>
                    <span className="highlight-chip__label">{m.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </section>

          {/* Multi-Track Interactive SVG Timeline */}
          <section className="review-card">
            <div className="review-card__head">
              <h2>Room Attention &amp; Delivery Timeline</h2>
              <span className="review-card__sub">
                Click to seek · Left/Right arrows &plusmn;5s
              </span>
            </div>

            <div className="timeline-legend">
              {PERSONA_IDS.map((id) => (
                <span key={id} className="timeline-legend__item">
                  <span
                    className="timeline-legend__swatch"
                    style={{ backgroundColor: personaMeta[id].lineColor }}
                  />
                  {personaMeta[id].name}
                </span>
              ))}
              {priorAttempt ? (
                <span className="timeline-legend__item timeline-legend__item--ghost">
                  <span className="timeline-legend__dash" />
                  Prior attempt
                </span>
              ) : null}
              <span className="timeline-legend__item">
                <span className="timeline-legend__swatch timeline-legend__swatch--pause" />
                Pause &ge;3s
              </span>
              <span className="timeline-legend__item">
                <span className="timeline-legend__swatch timeline-legend__swatch--filler" />
                Filler
              </span>
              <span className="timeline-legend__item">
                <span className="timeline-legend__swatch timeline-legend__swatch--gold" />
                Laugh / Key phrase
              </span>
            </div>

            <div className="timeline-wrap">
              <svg
                className="timeline-svg"
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                role="slider"
                tabIndex={0}
                aria-label="Speech timeline"
                aria-valuemin={0}
                aria-valuemax={Math.round(effectiveDuration)}
                aria-valuenow={Math.round(currentTimeSec)}
                onClick={handleTimelineClick}
                onMouseMove={handleTimelineMove}
                onMouseLeave={() => setHoveredTimeSec(null)}
                onKeyDown={handleTimelineKeyDown}
              >
                {/* Horizontal guide lines */}
                {[25, 50, 75].map((pct) => (
                  <line
                    key={pct}
                    x1={padLeft}
                    x2={svgWidth - padRight}
                    y1={pctToY(pct)}
                    y2={pctToY(pct)}
                    stroke="rgba(174, 182, 219, 0.12)"
                    strokeWidth="1"
                  />
                ))}

                {/* Pause bands */}
                {result.pauses.map((p, idx) => {
                  const x1 = timeToX(p.startSec);
                  const x2 = timeToX(p.endSec);
                  const w = Math.max(3, x2 - x1);
                  const isLong = p.durationSec >= 3;
                  return (
                    <rect
                      key={`pause-${idx}`}
                      x={x1}
                      y={chartTop}
                      width={w}
                      height={chartH}
                      fill={
                        isLong
                          ? "rgba(245, 196, 81, 0.24)"
                          : "rgba(174, 182, 219, 0.08)"
                      }
                    />
                  );
                })}

                {/* Prior attempt Ghost lines (25% dashed) */}
                {priorAttempt && priorAttempt.history.length >= 2
                  ? PERSONA_IDS.map((id) => (
                      <polyline
                        key={`ghost-${id}`}
                        fill="none"
                        stroke={personaMeta[id].lineColor}
                        strokeWidth="1.8"
                        strokeDasharray="4 4"
                        opacity="0.25"
                        points={buildPersonaLine(
                          priorAttempt.history,
                          id,
                          priorDuration
                        )}
                      />
                    ))
                  : null}

                {/* Current 3 persona attention lines */}
                {PERSONA_IDS.map((id) => (
                  <polyline
                    key={`line-${id}`}
                    fill="none"
                    stroke={personaMeta[id].lineColor}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={buildPersonaLine(
                      result.history,
                      id,
                      effectiveDuration
                    )}
                  />
                ))}

                {/* Curveball vertical dashed line */}
                {typeof result.curveballTimeSec === "number" ? (
                  <g>
                    <line
                      x1={timeToX(result.curveballTimeSec)}
                      x2={timeToX(result.curveballTimeSec)}
                      y1={chartTop}
                      y2={svgHeight - 18}
                      stroke="#C084FC"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                    />
                    <text
                      x={Math.min(
                        svgWidth - 70,
                        timeToX(result.curveballTimeSec) + 5
                      )}
                      y={chartTop + 12}
                      fill="#D8B4FE"
                      fontSize="11"
                      fontWeight="700"
                    >
                      Curveball
                    </text>
                  </g>
                ) : null}

                {/* Vocal energy wave strip */}
                {vocalWavePath ? (
                  <path
                    d={vocalWavePath}
                    fill="rgba(141, 180, 255, 0.18)"
                    stroke="rgba(141, 180, 255, 0.45)"
                    strokeWidth="1"
                  />
                ) : null}

                {/* Window markers: laughs, body acts, word-of-day diamonds */}
                {result.speechWindows.map((w, idx) => {
                  const midX = timeToX((w.startSec + w.endSec) / 2);
                  return (
                    <g key={`win-mk-${idx}`}>
                      {w.jokeLanded ? (
                        <circle
                          cx={midX}
                          cy={chartTop + 10}
                          r="5"
                          fill="#F5C451"
                          stroke="#0F1226"
                          strokeWidth="1.5"
                        >
                          <title>Joke landed ({formatClock(w.startSec)})</title>
                        </circle>
                      ) : null}

                      {w.wordOfDayUses > 0 ? (
                        <polygon
                          points={`${midX},${chartBottom - 10} ${midX + 5},${chartBottom - 4} ${midX},${chartBottom + 2} ${midX - 5},${chartBottom - 4}`}
                          fill="#F5C451"
                          stroke="#0F1226"
                          strokeWidth="1.2"
                        >
                          <title>
                            Key phrase used ({formatClock(w.startSec)})
                          </title>
                        </polygon>
                      ) : null}

                      {w.bodyAct !== "none" ? (
                        <rect
                          x={midX - 4}
                          y={194}
                          width="8"
                          height="8"
                          rx="2"
                          fill={
                            POSITIVE_BODY_ACTS.has(w.bodyAct)
                              ? "#5FD6B4"
                              : "#FF7B89"
                          }
                        >
                          <title>
                            {formatBodyActLabel(w.bodyAct)}
                            {w.bodyNote ? `: ${w.bodyNote}` : ""}
                          </title>
                        </rect>
                      ) : null}
                    </g>
                  );
                })}

                {/* Filler ticks along bottom track */}
                {ah.moments.map((f, idx) => {
                  const x = timeToX(f.timeSec);
                  return (
                    <line
                      key={`filler-${idx}`}
                      x1={x}
                      x2={x}
                      y1={226}
                      y2={242}
                      stroke="#FF7B89"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    >
                      <title>
                        &ldquo;{f.word}&rdquo; at {formatClock(f.timeSec)}
                      </title>
                    </line>
                  );
                })}

                {/* Hover preview line */}
                {hoveredTimeSec !== null ? (
                  <line
                    x1={timeToX(hoveredTimeSec)}
                    x2={timeToX(hoveredTimeSec)}
                    y1={chartTop}
                    y2={svgHeight - 6}
                    stroke="rgba(255, 255, 255, 0.35)"
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                  />
                ) : null}

                {/* Active playback cursor */}
                <line
                  x1={timeToX(currentTimeSec)}
                  x2={timeToX(currentTimeSec)}
                  y1={chartTop - 4}
                  y2={svgHeight - 4}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <circle
                  cx={timeToX(currentTimeSec)}
                  cy={chartTop - 2}
                  r="4"
                  fill="#FFFFFF"
                />
              </svg>
            </div>

            {/* Numbered HTML buttons for grounded notes */}
            {groundedNotesWithTime.length > 0 ? (
              <div
                className="timeline-note-buttons"
                aria-label="Grounded note markers"
              >
                {groundedNotesWithTime.map(({ note, idx }) => (
                  <button
                    key={`note-pin-${idx}`}
                    type="button"
                    className={`timeline-note-btn timeline-note-btn--${note.kind}${
                      selectedNoteIdx === idx ? " timeline-note-btn--active" : ""
                    }`}
                    onClick={() => {
                      setSelectedNoteIdx(idx);
                      if (note.timestampSec !== null) {
                        seekTo(Math.max(0, note.timestampSec - 1), true);
                      }
                    }}
                    title={`${noteKindLabel(note.kind)} at ${formatClock(
                      note.timestampSec ?? 0
                    )}: ${note.point}`}
                  >
                    <span className="timeline-note-btn__num">{idx + 1}</span>
                    <span className="timeline-note-btn__time">
                      {formatClock(note.timestampSec ?? 0)}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {/* Inner-Monologue Reveal ("What the Room Was Secretly Thinking") */}
            {inspectedWindow ? (
              <div className="monologue-box">
                <div className="monologue-box__head">
                  <h3>What the Room Was Secretly Thinking</h3>
                  <span className="monologue-box__time">
                    {formatClock(inspectedWindow.startSec)} –{" "}
                    {formatClock(inspectedWindow.endSec)}
                  </span>
                </div>
                {inspectedWindow.bodyAct !== "none" ? (
                  <p className="monologue-box__body-cue">
                    <strong>Body cue:</strong>{" "}
                    {formatBodyActLabel(inspectedWindow.bodyAct)}
                    {inspectedWindow.bodyNote
                      ? ` — ${inspectedWindow.bodyNote}`
                      : ""}
                  </p>
                ) : null}
                <div className="monologue-box__grid">
                  {PERSONA_IDS.map((id) => {
                    const reaction = inspectedWindow.reactions.find(
                      (r) => r.personaId === id
                    );
                    const thought =
                      reaction?.innerThought?.trim() ||
                      reaction?.stageBubble?.trim() ||
                      "Listening closely…";
                    return (
                      <div key={id} className="monologue-item">
                        <span
                          className="monologue-item__name"
                          style={{ color: personaMeta[id].lineColor }}
                        >
                          {personaMeta[id].name}
                        </span>
                        <p className="monologue-item__text">
                          &ldquo;{thought}&rdquo;
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>

          {/* Deterministic Role Reports */}
          <section className="review-card">
            <h2>Club Role Reports</h2>
            <div className="role-grid">
              {/* Timer */}
              <div className="role-tile">
                <div className="role-tile__top">
                  <span className="role-tile__label">Timer</span>
                  <span
                    className={`timer-badge timer-badge--${timer.light}`}
                  >
                    {timer.qualifies
                      ? "Qualified"
                      : timer.status === "under"
                        ? "Under time"
                        : "Overtime"}
                  </span>
                </div>
                <p className="role-tile__big">{timer.formatted}</p>
                <p className="role-tile__sub">{timer.preset.label}</p>
              </div>

              {/* Ah-Counter */}
              <div className="role-tile">
                <div className="role-tile__top">
                  <span className="role-tile__label">Ah-Counter</span>
                  <span className="role-tile__pill">
                    {ah.total === 0 ? "Clean!" : `${ah.total} fillers`}
                  </span>
                </div>
                <p className="role-tile__big">{ah.total}</p>
                <div className="role-tile__chips">
                  {Object.entries(ah.byWord).length > 0 ? (
                    Object.entries(ah.byWord).map(([word, count]) => (
                      <span key={word} className="mini-chip">
                        {word} &times;{count}
                      </span>
                    ))
                  ) : (
                    <span className="role-tile__sub">No vocal fillers heard</span>
                  )}
                </div>
              </div>

              {/* Word of the Day */}
              <div className="role-tile">
                <div className="role-tile__top">
                  <span className="role-tile__label">
                    {scenario.keyPhraseLabel}
                  </span>
                  <span
                    className={`role-tile__pill ${
                      wod.used ? "role-tile__pill--ok" : ""
                    }`}
                  >
                    {wod.used ? `Used ${wod.count}×` : "Missed"}
                  </span>
                </div>
                <p className="role-tile__word">
                  {wod.wordOfDay || "None set"}
                </p>
                <p className="role-tile__sub">
                  {result.config.wordMeaning || "Weave it in naturally."}
                </p>
              </div>

              {/* Pauses & Pace */}
              <div className="role-tile">
                <div className="role-tile__top">
                  <span className="role-tile__label">Pauses &amp; Pace</span>
                  <span className="role-tile__pill">
                    {result.wpm > 0 ? `${result.wpm} WPM` : "— WPM"}
                  </span>
                </div>
                <p className="role-tile__big">{pauses.count} pauses</p>
                <p className="role-tile__sub">
                  {pauses.powerCount} power · {pauses.awkwardCount} long (&gt;4s)
                  · max {pauses.longestSec}s
                  {result.vocalDynamicRangeDb > 0
                    ? ` · ${result.vocalDynamicRangeDb} dB range`
                    : ""}
                </p>
              </div>
            </div>
          </section>

          {/* Collapsible Transcript */}
          <section className="review-card">
            <details className="transcript-details">
              <summary className="transcript-details__summary">
                <span>Full Timed Transcript</span>
                <span className="transcript-details__count">
                  {result.speechWindows.length} clips
                </span>
              </summary>
              <div className="transcript-list">
                {result.speechWindows.length === 0 ? (
                  <p className="review-empty">No transcript clips recorded.</p>
                ) : (
                  result.speechWindows.map((w, idx) => (
                    <div key={`tr-${idx}`} className="transcript-row">
                      <button
                        type="button"
                        className="seek-chip"
                        onClick={() => seekTo(w.startSec, true)}
                      >
                        &#9654; {formatClock(w.startSec)}
                      </button>
                      <p className="transcript-row__text">
                        {w.transcript.trim() ? (
                          highlightTranscriptSegment(
                            w.transcript,
                            result.config.wordOfDay
                          ).map((seg, sIdx) =>
                            seg.kind === "filler" ? (
                              <mark
                                key={sIdx}
                                className="transcript-mark transcript-mark--filler"
                              >
                                {seg.text}
                              </mark>
                            ) : seg.kind === "wod" ? (
                              <mark
                                key={sIdx}
                                className="transcript-mark transcript-mark--wod"
                              >
                                {seg.text}
                              </mark>
                            ) : (
                              <span key={sIdx}>{seg.text}</span>
                            )
                          )
                        ) : (
                          <span className="transcript-row__silent">
                            (pause / silence)
                          </span>
                        )}
                      </p>
                    </div>
                  ))
                )}

                {result.question && result.answerTranscript ? (
                  <div className="transcript-qna">
                    <h3>Q&amp;A Answer</h3>
                    <p className="transcript-qna__q">
                      {personaMeta[result.question.personaId].name}: &ldquo;
                      {stripVocalTags(result.question.question)}&rdquo;
                    </p>
                    <p className="transcript-qna__a">
                      {result.answerTranscript}
                    </p>
                  </div>
                ) : null}
              </div>
            </details>
          </section>
        </div>

        {/* Right Column: Audience Verdicts, 8-Area Scorecard, Grammarian, Curveball/Q&A */}
        <div className="review-col">
          {evaluation ? (
            <>
              {/* What the Room Thought */}
              <section className="review-card">
                <h2>What the Room Thought</h2>
                <div className="verdicts-grid">
                  {PERSONA_IDS.map((id) => {
                    const verdictObj = evaluation.audienceVerdicts.find(
                      (v) => v.personaId === id
                    );
                    const cleanVerdict = stripVocalTags(
                      verdictObj?.verdict ?? ""
                    );
                    return (
                      <div key={id} className="verdict-card">
                        <div className="verdict-card__head">
                          <div>
                            <p
                              className="verdict-card__name"
                              style={{ color: personaMeta[id].lineColor }}
                            >
                              {personaMeta[id].name}
                            </p>
                            <p className="verdict-card__role">
                              {personaMeta[id].role}
                            </p>
                          </div>
                          <span className="verdict-card__att">
                            {finalAttention[id]}%
                          </span>
                        </div>
                        <p className="verdict-card__text">
                          &ldquo;{cleanVerdict}&rdquo;
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 8-Area Scorecard */}
              <section className="review-card">
                <div className="review-card__head">
                  <h2>8-Area Scorecard</h2>
                  {evaluation.calibratedByDecisionApi ? (
                    <span className="calibrated-badge">
                      Calibrated by Gemini Decision API
                    </span>
                  ) : null}
                </div>

                <div className="scorecard-list">
                  {evaluation.scorecard.map((row) => {
                    const displayArea =
                      !result.config.camera &&
                      row.area === "Stage Presence & Body Language"
                        ? "Vocal Presence & Composure"
                        : row.area;
                    return (
                      <div key={row.area} className="scorecard-row">
                        <div className="scorecard-row__top">
                          <span className="scorecard-row__area">
                            {displayArea}
                          </span>
                          <div
                            className="scorecard-squares"
                            aria-label={`${row.score} out of 5`}
                          >
                            {[1, 2, 3, 4, 5].map((n) => (
                              <span
                                key={n}
                                className={`scorecard-sq${
                                  n <= row.score ? " scorecard-sq--on" : ""
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                        <p className="scorecard-row__note">{row.note}</p>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Grammarian */}
              <section className="review-card">
                <h2>Grammarian</h2>
                {evaluation.grammarian.bestPhrase.quote.trim() ? (
                  <div className="grammarian-best">
                    <span className="grammarian-label">Best phrase</span>
                    <blockquote>
                      &ldquo;{evaluation.grammarian.bestPhrase.quote}&rdquo;
                    </blockquote>
                    <p>{evaluation.grammarian.bestPhrase.why}</p>
                  </div>
                ) : null}

                {evaluation.grammarian.slips.length > 0 ? (
                  <div className="grammarian-slips">
                    <span className="grammarian-label">Cleaner phrasing</span>
                    <ul>
                      {evaluation.grammarian.slips.map((slip, idx) => (
                        <li key={`slip-${idx}`}>
                          <span className="grammarian-slip__old">
                            &ldquo;{slip.quote}&rdquo;
                          </span>
                          <span aria-hidden="true"> &rarr; </span>
                          <span className="grammarian-slip__new">
                            &ldquo;{slip.fix}&rdquo;
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="review-empty">
                    Clean phrasing throughout — no notable slips flagged.
                  </p>
                )}
              </section>

              {/* Curveball & Q&A Feedback */}
              {evaluation.curveballFeedback || evaluation.qnaFeedback ? (
                <section className="review-card">
                  <h2>Stage Challenges</h2>
                  {evaluation.curveballFeedback ? (
                    <div className="challenge-block">
                      <h3>Curveball</h3>
                      {result.curveball ? (
                        <p className="challenge-block__prompt">
                          &ldquo;{result.curveball.text}&rdquo;
                        </p>
                      ) : null}
                      <p className="challenge-block__feedback">
                        {evaluation.curveballFeedback}
                      </p>
                    </div>
                  ) : null}

                  {evaluation.qnaFeedback ? (
                    <div className="challenge-block">
                      <h3>Q&amp;A Hot Seat</h3>
                      {result.question ? (
                        <p className="challenge-block__prompt">
                          {personaMeta[result.question.personaId].name}: &ldquo;
                          {stripVocalTags(result.question.question)}&rdquo;
                        </p>
                      ) : null}
                      <p className="challenge-block__feedback">
                        {evaluation.qnaFeedback}
                      </p>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </>
          ) : !evalLoading ? (
            <section className="review-card review-placeholder">
              <h2>Deterministic Summary Mode</h2>
              <p className="review-empty">
                Viewing your timing, filler counts, and replay without AI
                evaluation.
              </p>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export default ReviewPage;
