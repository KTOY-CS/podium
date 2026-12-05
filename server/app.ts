import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";

export interface MinimalBrain {
  name: "gemini" | "demo";
}

export interface CreateAppOptions {
  brain: MinimalBrain;
  staticDir?: string;
}

export function createApp({ brain, staticDir }: CreateAppOptions) {
  const app = express();

  app.use(express.json({ limit: "40mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, mode: brain.name });
  });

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
      err: { status?: number; type?: string; message?: string },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err?.type === "entity.too.large" || err?.status === 413) {
        res.status(413).json({
          error: "Payload too large. Try a shorter clip or disable video upload.",
        });
        return;
      }
      if (err?.status === 400) {
        res.status(400).json({ error: err.message || "Invalid JSON payload." });
        return;
      }
      res.status(500).json({ error: "Unexpected server error." });
    }
  );

  return app;
}
