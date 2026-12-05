import type {
  AudienceProfile,
  AudienceRequest,
  CurveballModel,
  CurveballRequest,
  EvaluateRequest,
  Evaluation,
  FlawedSpeech,
  GradeRequest,
  GradeResult,
  LiveTokenRequest,
  LiveTokenResponse,
  QuestionModel,
  QuestionRequest,
  RetakeCompareModel,
  RetakeCompareRequest,
  RetakeModel,
  RetakeRequest,
  ScenarioId,
  TopicModel,
  WindowRequest,
  WindowResult,
} from "../../shared/schemas.js";

async function extractErrorMessage(res: Response): Promise<string> {
  const fallback = `Request failed (${res.status} ${res.statusText || "Error"})`;
  try {
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const data = (await res.json()) as {
        error?: unknown;
        message?: unknown;
        details?: unknown;
      };
      if (typeof data.error === "string" && data.error.trim()) {
        return data.error.trim();
      }
      if (typeof data.message === "string" && data.message.trim()) {
        return data.message.trim();
      }
    } else {
      const text = (await res.text()).trim();
      if (text) return text;
    }
  } catch {
    // Ignore body parse errors
  }
  return fallback;
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs?: number
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  if (timeoutMs !== undefined && timeoutMs > 0) {
    timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);
  }

  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      const msg = await extractErrorMessage(res);
      throw new Error(msg);
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(
        timeoutMs
          ? `Request to ${url} timed out after ${Math.round(timeoutMs / 1000)}s.`
          : `Request to ${url} was cancelled.`
      );
    }
    throw err;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export function fetchHealth(): Promise<{
  ok: boolean;
  mode: "gemini" | "demo";
}> {
  return requestJson("/api/health", { method: "GET" }, 8000);
}

export function fetchTopic(scenarioId: ScenarioId): Promise<TopicModel> {
  return requestJson(
    "/api/topic",
    {
      method: "POST",
      body: JSON.stringify({ scenarioId }),
    },
    15000
  );
}

export function postWindow(
  body: WindowRequest,
  timeoutMs = 15000
): Promise<WindowResult> {
  return requestJson(
    "/api/window",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    timeoutMs
  );
}

export function fetchCurveball(
  body: CurveballRequest
): Promise<CurveballModel> {
  return requestJson(
    "/api/curveball",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    12000
  );
}

export function fetchQuestion(body: QuestionRequest): Promise<QuestionModel> {
  return requestJson(
    "/api/question",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    15000
  );
}

export function postEvaluate(body: EvaluateRequest): Promise<Evaluation> {
  return requestJson(
    "/api/evaluate",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    60000
  );
}

export function postRetake(body: RetakeRequest): Promise<RetakeModel> {
  return requestJson(
    "/api/retake",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    20000
  );
}

export function postRetakeCompare(
  body: RetakeCompareRequest
): Promise<RetakeCompareModel> {
  return requestJson(
    "/api/retake/compare",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    20000
  );
}

export function postAudience(body: AudienceRequest): Promise<AudienceProfile> {
  return requestJson(
    "/api/audience",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    20000
  );
}

export function fetchLiveToken(
  body: LiveTokenRequest
): Promise<LiveTokenResponse> {
  return requestJson(
    "/api/live-token",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    8000
  );
}

export function fetchFlawedSpeech(): Promise<FlawedSpeech> {
  return requestJson("/api/reverse/speech", { method: "POST" }, 20000);
}

export function postGrade(body: GradeRequest): Promise<GradeResult> {
  return requestJson(
    "/api/reverse/grade",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    45000
  );
}
