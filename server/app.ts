import express, {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod/v4";
import {
  AudienceRequestZ,
  CurveballRequestZ,
  EvaluateRequestZ,
  GradeRequestZ,
  LiveTokenRequestZ,
  QuestionRequestZ,
  RetakeCompareRequestZ,
  RetakeRequestZ,
  TopicRequestZ,
  TtsRequestZ,
  WindowRequestZ,
} from "../shared/schemas.js";
import { SchemaError } from "./brain/gemini.js";
import type { Brain } from "./brain/types.js";
import type { GenAIClientLike } from "./lib/client.js";
import { getEnv, type PodiumEnv } from "./lib/env.js";
import { fallbackWindow } from "./lib/post.js";
import { mintLiveToken } from "./live/token.js";

export interface CreateAppOptions {
  brain: Brain;
  staticDir?: string;
  client?: GenAIClientLike;
  env?: Pick<PodiumEnv, "GEMINI_LIVE_MODEL" | "GEMINI_LIVE_THINKING_MODEL">;
  rateLimitPerMin?: number;
}

function createRateLimiter(maxPerMin: number): RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const existing = buckets.get(ip);

    if (!existing || now >= existing.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }

    if (existing.count >= maxPerMin) {
      res.status(429).json({
        error: "Rate limit exceeded. Please pause briefly and try again.",
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

function asyncRoute(
  handler: (req: Request, res: Response) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

export function createApp({
  brain,
  staticDir,
  client,
  env,
  rateLimitPerMin = 240,
}: CreateAppOptions) {
  const app = express();
  const resolvedEnv = env ?? getEnv();

  // Lesson 5: Mount 40mb JSON limit before all routes
  app.use(express.json({ limit: "40mb" }));
  app.use("/api", createRateLimiter(rateLimitPerMin));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, mode: brain.name });
  });

  app.post(
    "/api/topic",
    asyncRoute(async (req, res) => {
      const parsed = TopicRequestZ.parse(req.body ?? {});
      const data = await brain.topic(parsed.scenarioId);
      res.json(data);
    })
  );

  // Lesson 6: On brain failure, /api/window returns HTTP 200 with fallbackWindow + error
  app.post(
    "/api/window",
    asyncRoute(async (req, res) => {
      const parsed = WindowRequestZ.parse(req.body);
      try {
        const data = await brain.window(parsed);
        res.json(data);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Window analysis failed.";
        res
          .status(200)
          .json(fallbackWindow(parsed.startSec, parsed.endSec, message));
      }
    })
  );

  app.post(
    "/api/curveball",
    asyncRoute(async (req, res) => {
      const parsed = CurveballRequestZ.parse(req.body);
      const data = await brain.curveball(parsed);
      res.json(data);
    })
  );

  app.post(
    "/api/question",
    asyncRoute(async (req, res) => {
      const parsed = QuestionRequestZ.parse(req.body);
      const data = await brain.question(parsed);
      res.json(data);
    })
  );

  app.post(
    "/api/evaluate",
    asyncRoute(async (req, res) => {
      const parsed = EvaluateRequestZ.parse(req.body);
      const data = await brain.evaluate(parsed);
      res.json(data);
    })
  );

  app.post(
    "/api/reverse/speech",
    asyncRoute(async (_req, res) => {
      const data = await brain.flawedSpeech();
      res.json(data);
    })
  );

  app.post(
    "/api/reverse/grade",
    asyncRoute(async (req, res) => {
      const parsed = GradeRequestZ.parse(req.body);
      const data = await brain.grade(parsed);
      res.json(data);
    })
  );

  app.post(
    "/api/retake",
    asyncRoute(async (req, res) => {
      const parsed = RetakeRequestZ.parse(req.body);
      const data = await brain.retake(parsed);
      res.json(data);
    })
  );

  app.post(
    "/api/retake/compare",
    asyncRoute(async (req, res) => {
      const parsed = RetakeCompareRequestZ.parse(req.body);
      const data = await brain.retakeCompare(parsed);
      res.json(data);
    })
  );

  app.post(
    "/api/audience",
    asyncRoute(async (req, res) => {
      const parsed = AudienceRequestZ.parse(req.body);
      const data = await brain.audience(parsed.description);
      res.json(data);
    })
  );

  // Lesson 13 & 14: Voice allowlist via TtsRequestZ, 204 fallback when null
  app.post(
    "/api/tts",
    asyncRoute(async (req, res) => {
      const parsed = TtsRequestZ.parse(req.body);
      const wav = await brain.tts(parsed);
      if (!wav || wav.byteLength === 0) {
        res.status(204).end();
        return;
      }
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(wav);
    })
  );

  app.post(
    "/api/live-token",
    asyncRoute(async (req, res) => {
      const parsed = LiveTokenRequestZ.parse(req.body);
      const data = await mintLiveToken(parsed, {
        client,
        env: resolvedEnv,
      });
      res.json(data);
    })
  );

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get("*", (_req, res) => {
      const indexHtml = path.join(staticDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Not found");
      }
    });
  }

  app.use(
    (
      err: unknown,
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err instanceof z.ZodError) {
        res.status(400).json({
          error: "Invalid request payload.",
          details: z.prettifyError(err),
        });
        return;
      }

      const httpErr = err as { status?: number; type?: string; message?: string };
      if (httpErr?.type === "entity.too.large" || httpErr?.status === 413) {
        res.status(413).json({
          error: "Payload too large. Try a shorter clip or disable video upload.",
        });
        return;
      }

      if (httpErr?.status === 400) {
        res.status(400).json({
          error: httpErr.message || "Invalid JSON payload.",
        });
        return;
      }

      if (err instanceof SchemaError) {
        res.status(502).json({
          error: "Upstream model returned invalid structured data.",
        });
        return;
      }

      res.status(502).json({
        error:
          err instanceof Error && err.message
            ? err.message
            : "Upstream AI service error.",
      });
    }
  );

  return app;
}
