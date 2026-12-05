import { GeminiBrain } from "../server/brain/gemini.js";
import { createGenAIClient, pcmBytesToWav } from "../server/lib/client.js";
import { getEnv, loadEnv } from "../server/lib/env.js";

loadEnv();
const env = getEnv();

if (!env.GEMINI_API_KEY) {
  console.error("[probe] GEMINI_API_KEY is not set in environment or .env.");
  process.exit(1);
}

const client = createGenAIClient(env.GEMINI_API_KEY, env.GEMINI_API_VERSION);
const brain = new GeminiBrain(client, env);

async function run() {
  console.log(
    `[probe] Testing fast=${env.GEMINI_FAST_MODEL}, eval=${env.GEMINI_EVAL_MODEL}, tts=${env.GEMINI_TTS_MODEL}`
  );

  // 1. Topic structured JSON
  const t0 = Date.now();
  const topic = await brain.topic("club");
  console.log(
    `[probe] topic OK (${Date.now() - t0}ms): "${topic.topic}" | word="${topic.wordOfDay}"`
  );

  // 2. Multimodal audio window (1s 16kHz silent WAV)
  const t1 = Date.now();
  const silentPcm = new Uint8Array(16000 * 2);
  const silentWav = pcmBytesToWav(silentPcm, 16000, 1, 16);
  const win = await brain.window({
    audioBase64: silentWav.toString("base64"),
    startSec: 0,
    endSec: 6,
    phase: "speech",
    topic: topic.topic,
    wordOfDay: topic.wordOfDay,
    scenarioId: "club",
    recentTranscript: "",
  });
  console.log(
    `[probe] window OK (${Date.now() - t1}ms): transcript=${JSON.stringify(win.transcript)} fillers=${win.fillers.length} reactions=${win.reactions.length}`
  );

  // 3. Gemini 3.8 Expressive TTS
  const t2 = Date.now();
  const wav = await brain.tts({
    text: "<throat-clearing> Clean structure. <short pause> Keep going.",
    voice: "Charon",
    style: "measured, sceptical senior executive, dry wit",
    fast: false,
  });
  if (!wav) {
    console.warn(`[probe] tts returned null (${Date.now() - t2}ms)`);
  } else {
    const header = wav.subarray(0, 4).toString("ascii");
    console.log(
      `[probe] tts OK (${Date.now() - t2}ms): ${wav.byteLength} bytes (header="${header}")`
    );
  }
}

run().catch((err) => {
  console.error("[probe] FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
