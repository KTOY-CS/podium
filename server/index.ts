import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { getEnv, loadEnv } from "./lib/env.js";

loadEnv();
const env = getEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(__dirname, "../dist/web");

const brain = {
  name: "demo" as const,
};

const app = createApp({ brain, staticDir });

app.listen(env.PORT, () => {
  console.log(
    `[podium] Listening on http://localhost:${env.PORT} (mode: ${brain.name})`
  );
});
