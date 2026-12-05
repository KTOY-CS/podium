import { createGenAIClient } from "../server/lib/client.js";
import { getEnv, loadEnv } from "../server/lib/env.js";
import { mintLiveToken } from "../server/live/token.js";

loadEnv();
const env = getEnv();

if (!env.GEMINI_API_KEY) {
  console.error("[probe-live] GEMINI_API_KEY is not set in environment or .env.");
  process.exit(1);
}

const client = createGenAIClient(env.GEMINI_API_KEY, env.GEMINI_API_VERSION);

async function run() {
  console.log(
    `[probe-live] Testing stage=${env.GEMINI_LIVE_MODEL}, hotseat=${env.GEMINI_LIVE_THINKING_MODEL}`
  );

  const stage = await mintLiveToken(
    {
      mode: "stage",
      topic: "A small mistake that taught a lasting lesson",
    },
    { client, env }
  );
  console.log(
    `[probe-live] stage OK: model=${stage.model} mode=${stage.token ? "ephemeral-token" : `relay(${stage.wsRelayPath})`} expiresAt=${stage.expiresAt}`
  );

  const hotseat = await mintLiveToken(
    {
      mode: "hotseat",
      personaId: "tan",
      topic: "A small mistake that taught a lasting lesson",
      transcript: "I hiked Mount Kinabalu in brand new boots and learned to prepare early.",
      openingQuestion: "What single habit would you change first?",
    },
    { client, env }
  );
  console.log(
    `[probe-live] hotseat OK: model=${hotseat.model} mode=${hotseat.token ? "ephemeral-token" : `relay(${hotseat.wsRelayPath})`} expiresAt=${hotseat.expiresAt}`
  );
}

run().catch((err) => {
  console.error(
    "[probe-live] FAILED:",
    err instanceof Error ? err.message : String(err)
  );
  process.exit(1);
});
