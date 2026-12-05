import { useCallback, useEffect, useRef, useState } from "react";
import { SCENARIOS } from "../../shared/scenarios";
import type { Evaluation, ScenarioId } from "../../shared/schemas";
import { fetchHealth } from "./api";
import { LandingPage } from "./pages/LandingPage";
import { ReviewPage } from "./pages/ReviewPage";
import { SetupPage } from "./pages/SetupPage";
import { StagePage } from "./pages/StagePage";
import type { PriorAttempt, SessionConfig, SessionResult } from "./types";

type AppView = "landing" | "setup" | "stage" | "review";

function buildDefaultConfig(): SessionConfig {
  const defaultScenario = SCENARIOS.club;
  const firstPrompt = defaultScenario.samplePrompts[0];
  let camera = true;
  if (typeof window !== "undefined") {
    const param = new URLSearchParams(window.location.search).get("camera");
    if (param === "0") {
      camera = false;
    }
  }

  return {
    mode: "tableTopics",
    scenarioId: "club",
    topic: firstPrompt.topic,
    wordOfDay: firstPrompt.wordOfDay,
    wordMeaning: firstPrompt.meaning,
    presetId: defaultScenario.defaultPresetId,
    curveball: true,
    qna: true,
    camera,
    sounds: true,
    liveRoom: false,
  };
}

function revokeReplayUrl(url: string | null | undefined) {
  if (url && url.startsWith("blob:")) {
    URL.revokeObjectURL(url);
  }
}

export function App() {
  const [view, setView] = useState<AppView>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("setup") === "1") return "setup";
    }
    return "landing";
  });
  const [healthMode, setHealthMode] = useState<"gemini" | "demo">("demo");
  const [healthLoading, setHealthLoading] = useState(true);

  const [config, setConfig] = useState<SessionConfig>(buildDefaultConfig);
  const [autoFetchTopic, setAutoFetchTopic] = useState(false);

  const [sessionResult, setSessionResult] = useState<SessionResult | null>(
    null
  );
  const [priorAttempt, setPriorAttempt] = useState<PriorAttempt | null>(null);
  const latestEvaluatedRef = useRef<PriorAttempt | null>(null);
  const activeReplayUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchHealth()
      .then((res) => {
        if (cancelled) return;
        setHealthMode(res.mode === "gemini" ? "gemini" : "demo");
      })
      .catch(() => {
        if (cancelled) return;
        setHealthMode("demo");
      })
      .finally(() => {
        if (!cancelled) {
          setHealthLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Revoke any active replay blob URL on unmount
  useEffect(() => {
    return () => {
      revokeReplayUrl(activeReplayUrlRef.current);
      activeReplayUrlRef.current = null;
    };
  }, []);

  const replaceSessionResult = useCallback((next: SessionResult | null) => {
    const prevUrl = activeReplayUrlRef.current;
    const nextUrl = next?.replayUrl ?? null;
    if (prevUrl && prevUrl !== nextUrl) {
      revokeReplayUrl(prevUrl);
    }
    activeReplayUrlRef.current = nextUrl;
    setSessionResult(next);
  }, []);

  const handleEnterStudio = useCallback((scenarioId?: ScenarioId) => {
    if (scenarioId && SCENARIOS[scenarioId]) {
      const room = SCENARIOS[scenarioId];
      const firstPrompt = room.samplePrompts[0];
      setConfig((prev) => ({
        ...prev,
        scenarioId,
        presetId: prev.mode === "prepared" ? "prepared" : room.defaultPresetId,
        qna: room.forceQna ? true : prev.qna,
        topic: firstPrompt.topic,
        wordOfDay: firstPrompt.wordOfDay,
        wordMeaning: firstPrompt.meaning,
        audienceProfile: undefined,
      }));
    }
    setAutoFetchTopic(false);
    setView("setup");
  }, []);

  const handleBackHome = useCallback(() => {
    setView("landing");
  }, []);

  const handleStart = useCallback(
    (nextConfig: SessionConfig) => {
      setConfig(nextConfig);
      setAutoFetchTopic(false);
      if (latestEvaluatedRef.current) {
        setPriorAttempt(latestEvaluatedRef.current);
      }
      replaceSessionResult(null);
      setView("stage");
    },
    [replaceSessionResult]
  );

  const handleStageComplete = useCallback(
    (result: SessionResult) => {
      replaceSessionResult(result);
      setView("review");
    },
    [replaceSessionResult]
  );

  const handleStageBack = useCallback(() => {
    setAutoFetchTopic(false);
    setView("setup");
  }, []);

  const handleEvaluationReady = useCallback(
    (evaluationOrScore: Evaluation | number) => {
      if (!sessionResult) return;
      const score =
        typeof evaluationOrScore === "number"
          ? evaluationOrScore
          : evaluationOrScore.overallScore;
      latestEvaluatedRef.current = {
        topic: sessionResult.config.topic,
        score,
        history: sessionResult.history,
      };
    },
    [sessionResult]
  );

  const handlePracticeAgain = useCallback(() => {
    if (latestEvaluatedRef.current) {
      setPriorAttempt(latestEvaluatedRef.current);
    }
    replaceSessionResult(null);
    setView("stage");
  }, [replaceSessionResult]);

  const handleNewTopic = useCallback(() => {
    if (latestEvaluatedRef.current) {
      setPriorAttempt(latestEvaluatedRef.current);
    }
    replaceSessionResult(null);
    setAutoFetchTopic(true);
    setView("setup");
  }, [replaceSessionResult]);

  const matchingPriorAttempt =
    sessionResult &&
    priorAttempt &&
    priorAttempt.topic.trim().toLowerCase() ===
      sessionResult.config.topic.trim().toLowerCase()
      ? priorAttempt
      : null;

  return (
    <div className="podium-app">
      {view === "landing" && (
        <LandingPage
          healthMode={healthMode}
          healthLoading={healthLoading}
          onEnter={handleEnterStudio}
        />
      )}

      {view === "setup" && (
        <SetupPage
          initialConfig={config}
          healthMode={healthMode}
          healthLoading={healthLoading}
          autoFetchTopic={autoFetchTopic}
          onStart={handleStart}
          onHome={handleBackHome}
        />
      )}

      {view === "stage" && (
        <StagePage
          config={config}
          mode={healthMode}
          onComplete={handleStageComplete}
          onBack={handleStageBack}
        />
      )}

      {view === "review" && sessionResult && (
        <ReviewPage
          result={sessionResult}
          priorAttempt={matchingPriorAttempt}
          onPracticeAgain={handlePracticeAgain}
          onNewTopic={handleNewTopic}
          onEvaluationReady={handleEvaluationReady}
        />
      )}
    </div>
  );
}
