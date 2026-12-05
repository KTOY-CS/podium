import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { DemoBrain } from "./brain/demo.js";
import { GeminiBrain } from "./brain/gemini.js";
import type { Brain } from "./brain/types.js";
import { createGenAIClient, type GenAIClientLike } from "./lib/client.js";
import { getEnv, loadEnv } from "./lib/env.js";
import { attachLiveRelay } from "./live/token.js";

loadEnv();
const env = getEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(__dirname, "../dist/web");

let client: GenAIClientLike | undefined;
let brain: Brain;

if (env.GEMINI_API_KEY && !env.PODIUM_DEMO) {
  client = createGenAIClient(env.GEMINI_API_KEY, env.GEMINI_API_VERSION);
  brain = new GeminiBrain(client, env);
} else {
  brain = new DemoBrain();
}

const app = createApp({ brain, staticDir, client, env });
const server = http.createServer(app);
attachLiveRelay(server, { client, env });

server.listen(env.PORT, () => {
  console.log(
    `[podium] Listening on http://localhost:${env.PORT} (mode: ${brain.name})`
  );
});
