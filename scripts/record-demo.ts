import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import ffmpegPath from "ffmpeg-static";
import { createApp } from "../server/app.js";
import { DemoBrain } from "../server/brain/demo.js";
import { GeminiBrain } from "../server/brain/gemini.js";
import { createGenAIClient, pcmBytesToWav } from "../server/lib/client.js";
import { getEnv, loadEnv } from "../server/lib/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const STATIC_DIR = path.join(ROOT, "dist", "web");
const TMP_DIR = path.join(ROOT, "tmp", "demo-recording");
const OUTPUT_MP4 = path.join(ROOT, "podium-demo.mp4");
const PORT = 4199;

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

interface NarrationBeat {
  id: string;
  text: string;
}

const NARRATION_BEATS: NarrationBeat[] = [
  {
    id: "01-hook",
    text: "Podium is for anyone who speaks under pressure—founders pitching investors, candidates in interviews, or speakers at Toastmasters. <short pause> The problem? Practising alone in front of a mirror gives you zero real audience reaction, so you never know the exact second you lose the room.",
  },
  {
    id: "02-solution",
    text: "So we built Podium: a real-time multimodal rehearsal room that listens to every hesitation and watches your body language on webcam, then reacts live. <short pause> You can pick from eight one-click rooms—like Seed Pitch, Hot Seat Interview, Google Hackathon Finals Judges, or Classic Club—choose from five practice formats, or type any custom audience and Gemini seats them in seconds.",
  },
  {
    id: "03-stage",
    text: "Let's step up to the podium. During the three-two-one countdown, Podium calibrates to the room's noise floor so background chatter never triggers false pauses. <short pause> Now watch the front row—Mr Tan, Mei, and Auntie Rose. As you speak with open gestures and steady eye contact, Podium tracks local motion physics at zero milliseconds AND sends a three-frame webcam storyboard strip alongside sixteen-kilohertz audio to Gemini 4 Hydrogen every four seconds—so the room sees movement across time, not just a frozen snapshot. <short pause> Meanwhile, our expanded filler counter catches verbal crutches beyond just um and uh, the pauses meter tracks your silence, and the large Toastmasters timing color card shifts Green, Yellow, and Red with a live desk bell when time is up.",
  },
  {
    id: "04-panel-and-report",
    text: "When you finish your speech, you see live report-generation progress—and then the hall dims for a Judges' Panel Finale, where each listener delivers their verdict out loud in a distinct, gender-matched Gemini 3.8 Flash TTS voice. <short pause> Right at the top of the review page, instead of a wall of raw numbers, Podium gives you a full Toastmasters Evaluation Report: What You Did Right, What Can Be Improved, and Challenge Yourself Next Speech—parallel-calibrated with Gemini Decision 1. <short pause> Crucially, there are zero hallucinated quotes. Every quote is verified against your actual transcript, and unmatched claims are automatically stripped and reported transparently.",
  },
  {
    id: "05-replay-and-taketwo",
    text: "Click Fix This Moment for Take Two—Podium rewrites your weakest passage in your own voice so you can re-record a thirty-second retake and compare before-and-after metrics. <short pause> Below, click any Replay Moment—Peak Moment, Best Laugh, Body Gesture, Longest Pause, or Filler Cluster—and the un-mirrored replay jumps straight to one second before that exact beat.",
  },
  {
    id: "06-architecture-close",
    text: "Hover anywhere on the Room Attention Timeline to unlock What the Room Was Secretly Thinking, alongside deterministic Club Role Reports and an eight-area scorecard. <short pause> Under the hood, Podium orchestrates Gemini 4 Hydrogen, Gemini Decision 1, Gemini 3.8 Flash TTS, and Gemini 3.8 Live—backed by eighty-nine automated unit tests and graceful offline demo fallback. <short pause> Public speaking shouldn't be practised in a vacuum. With Podium, you rehearse in front of a room that reacts—so when it's time for the real stage, you've already won the room. Thank you!",
  },
];

function findBrowser(): string {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Could not find Chrome or Edge executable on this machine.");
}

function parseWavInfo(buf: Buffer): {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcmData: Buffer;
  durationSec: number;
} {
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bitsPerSample = buf.readUInt16LE(34);
  // Find "data" chunk
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "data") {
      const pcmData = buf.subarray(offset + 8, Math.min(buf.length, offset + 8 + size));
      const bytesPerSec = sampleRate * channels * (bitsPerSample / 8);
      return {
        sampleRate,
        channels,
        bitsPerSample,
        pcmData,
        durationSec: pcmData.length / bytesPerSec,
      };
    }
    offset += 8 + size;
  }
  const pcmData = buf.subarray(44);
  const bytesPerSec = sampleRate * channels * (bitsPerSample / 8);
  return {
    sampleRate,
    channels,
    bitsPerSample,
    pcmData,
    durationSec: pcmData.length / bytesPerSec,
  };
}

function synthesizeWindowsFallbackWav(text: string, outPath: string): Buffer {
  const clean = text.replace(/<[^<>]{1,40}>/g, " ").replace(/'/g, "''");
  const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = 1; $s.SetOutputToWaveFile('${outPath.replace(/\\/g, "\\\\")}'); $s.Speak('${clean}'); $s.Dispose();`;
  execFileSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
  return fs.readFileSync(outPath);
}

async function generateNarrationTracks(): Promise<{
  masterWavPath: string;
  durationsMs: Record<string, number>;
  totalSec: number;
}> {
  loadEnv();
  const env = getEnv();
  const gemini =
    env.GEMINI_API_KEY
      ? new GeminiBrain(createGenAIClient(env.GEMINI_API_KEY, env.GEMINI_API_VERSION), env)
      : null;

  const pcmParts: Buffer[] = [];
  const durationsMs: Record<string, number> = {};
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  const pauseSec = 0.55;

  for (const beat of NARRATION_BEATS) {
    const wavPath = path.join(TMP_DIR, `${beat.id}.wav`);
    let wavBuf: Buffer | null = null;

    if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 1000) {
      console.log(`[demo] Reusing cached narration "${beat.id}"...`);
      wavBuf = fs.readFileSync(wavPath);
    } else if (gemini) {
      try {
        console.log(`[demo] Synthesizing narration "${beat.id}" via Gemini 3.8 Flash TTS...`);
        wavBuf = await gemini.tts({
          text: beat.text,
          voice: "Kore",
          style: "warm, articulate, energetic hackathon presenter speaking clearly",
          fast: false,
        });
        if (wavBuf) {
          fs.writeFileSync(wavPath, wavBuf);
        }
      } catch (err) {
        console.warn(
          `[demo] Gemini TTS failed for ${beat.id}, falling back to Windows Speech:`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }

    if (!wavBuf) {
      console.log(`[demo] Using Windows Speech fallback for "${beat.id}"...`);
      wavBuf = synthesizeWindowsFallbackWav(beat.text, wavPath);
    }

    const info = parseWavInfo(wavBuf);
    sampleRate = info.sampleRate;
    channels = info.channels;
    bitsPerSample = info.bitsPerSample;

    const silenceBytes = Buffer.alloc(
      Math.round(sampleRate * pauseSec) * channels * (bitsPerSample / 8)
    );
    pcmParts.push(info.pcmData, silenceBytes);
    durationsMs[beat.id] = Math.round((info.durationSec + pauseSec) * 1000);
    console.log(
      `[demo]   -> ${beat.id}: ${(info.durationSec + pauseSec).toFixed(1)}s`
    );
  }

  const combinedPcm = Buffer.concat(pcmParts);
  const masterWav = pcmBytesToWav(combinedPcm, sampleRate, channels, bitsPerSample);
  const masterWavPath = path.join(TMP_DIR, "master-narration.wav");
  fs.writeFileSync(masterWavPath, masterWav);

  const totalSec =
    combinedPcm.length / (sampleRate * channels * (bitsPerSample / 8));
  console.log(`[demo] Master narration ready: ${totalSec.toFixed(1)}s`);
  return { masterWavPath, durationsMs, totalSec };
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((r) => setTimeout(r, ms));
}

async function run(): Promise<void> {
  if (!fs.existsSync(STATIC_DIR)) {
    throw new Error(`dist/web not found at ${STATIC_DIR}. Run npm.cmd run build first.`);
  }
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
    throw new Error("ffmpeg-static binary not found.");
  }

  fs.mkdirSync(TMP_DIR, { recursive: true });
  // Remove only stale webm recordings, keeping cached TTS wavs
  for (const f of fs.readdirSync(TMP_DIR)) {
    if (f.endsWith(".webm")) {
      fs.rmSync(path.join(TMP_DIR, f), { force: true });
    }
  }

  const { masterWavPath, durationsMs, totalSec } = await generateNarrationTracks();

  // Start local deterministic demo server for smooth, zero-flake choreography
  const demoBrain = new DemoBrain();
  const app = createApp({ brain: demoBrain, staticDir: STATIC_DIR });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(PORT, "127.0.0.1", resolve));
  console.log(`[demo] Demo server listening on http://127.0.0.1:${PORT}`);

  let videoWebmPath = "";
  const browser = await chromium.launch({
    executablePath: findBrowser(),
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--mute-audio",
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: {
        dir: TMP_DIR,
        size: { width: 1280, height: 720 },
      },
    });
    const page = await context.newPage();
    page.on("pageerror", (err) => console.error("[demo:pageerror]", err));
    page.on("console", (msg) => {
      if (msg.type() === "error") console.error("[demo:console.error]", msg.text());
    });

    const mark = () => Date.now();
    const waitRemaining = async (startMs: number, budgetMs: number) => {
      const rem = budgetMs - (Date.now() - startMs);
      if (rem > 0) await sleep(rem);
    };

    // --- BEAT 1: 10s Hook on Landing Hero ---
    const t1 = mark();
    await page.goto(`http://localhost:${PORT}/?speed=4`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("button.setup-cta", { timeout: 10000 });
    console.log("[demo] SetupPage loaded cleanly!");
    await sleep(1500);
    await waitRemaining(t1, durationsMs["01-hook"]);

    // --- BEAT 2: Solution — Showcase Scenario Rooms & Practice Formats ---
    const t2 = mark();
    await page.evaluate(() => window.scrollTo({ top: 380, behavior: "smooth" }));
    await sleep(1400);
    for (const label of ["The Seed Pitch", "The Hot Seat", "Google Hackathon", "Classic Club"]) {
      const btn = page.locator("button.scenario-card", { hasText: label }).first();
      if (await btn.count()) {
        await btn.click();
        await sleep(1600);
      }
    }
    await page.evaluate(() => window.scrollTo({ top: 760, behavior: "smooth" }));
    await sleep(1500);
    const storyRadio = page.locator("label.practice-radio", { hasText: "Story & Body Acting" }).first();
    if (await storyRadio.count()) {
      await storyRadio.click();
      await sleep(1400);
    }
    const ttRadio = page.locator("label.practice-radio", { hasText: "Table Topics" }).first();
    if (await ttRadio.count()) {
      await ttRadio.click();
      await sleep(1000);
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await waitRemaining(t2, durationsMs["02-solution"]);

    // --- BEAT 3: Live Stage Demo (Countdown + Reactions + Big Timing Color Card) ---
    const t3 = mark();
    const startBtn = page.locator("button.setup-cta").first();
    await startBtn.scrollIntoViewIfNeeded();
    await startBtn.click();
    console.log("[demo] Clicked Start rehearsing now!");
    await sleep(1200);
    const readyBtn = page.locator("button", { hasText: "I'm ready" }).first();
    if (await readyBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await readyBtn.click();
    }
    // Let countdown (3s) + live speech run while timing card transitions Green -> Yellow -> Red at ?speed=4
    await waitRemaining(t3, durationsMs["03-stage"]);

    // --- BEAT 4: End Speech -> Judges' Panel -> Toastmasters CRC Report ---
    const t4 = mark();
    const endBtn = page.locator("button", { hasText: "End speech" }).first();
    if (await endBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await endBtn.click();
    }
    // If Q&A appears, click Skip to evaluation so we flow straight into Judges' Panel + Report
    const skipQnaBtn = page.locator("button", { hasText: "Skip to evaluation" }).first();
    if (await skipQnaBtn.isVisible({ timeout: 6000 }).catch(() => false)) {
      await sleep(1800);
      await skipQnaBtn.click();
    }
    // Let Judges' Panel Finale play through all 3 judges + score count-up (~10s), then view Toastmasters Report
    await sleep(12000);
    const skipPanelBtn = page.locator("button", { hasText: "Skip to my results" }).first();
    if (await skipPanelBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await skipPanelBtn.click();
    }
    await sleep(1200);
    await page.evaluate(() => window.scrollTo({ top: 180, behavior: "smooth" }));
    await waitRemaining(t4, durationsMs["04-panel-and-report"]);

    // --- BEAT 5: Take Two + Replay Moments ---
    const t5 = mark();
    const fixBtn = page.locator("button", { hasText: "Fix this moment" }).first();
    if (await fixBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await fixBtn.click();
      await sleep(4500);
    }
    await page.evaluate(() => window.scrollTo({ top: 760, behavior: "smooth" }));
    await sleep(2500);
    const momentChip = page.locator("button.highlight-chip").first();
    if (await momentChip.isVisible({ timeout: 2000 }).catch(() => false)) {
      await momentChip.click();
      await sleep(2000);
    }
    await waitRemaining(t5, durationsMs["05-replay-and-taketwo"]);

    // --- BEAT 6: Timeline, Secret Thoughts, Scorecard & Close ---
    const t6 = mark();
    await page.evaluate(() => window.scrollTo({ top: 1250, behavior: "smooth" }));
    await sleep(4500);
    await page.evaluate(() => window.scrollTo({ top: 1750, behavior: "smooth" }));
    await sleep(4500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await waitRemaining(t6, durationsMs["06-architecture-close"]);
    await sleep(800);

    const video = page.video();
    await context.close();
    if (video) {
      videoWebmPath = await video.path();
    }
  } finally {
    await browser.close();
    server.close();
  }

  if (!videoWebmPath || !fs.existsSync(videoWebmPath)) {
    throw new Error("Playwright did not produce a recorded video file.");
  }

  console.log(`[demo] Muxing ${videoWebmPath} + ${masterWavPath} -> ${OUTPUT_MP4}...`);
  execFileSync(
    ffmpegPath,
    [
      "-y",
      "-i",
      videoWebmPath,
      "-i",
      masterWavPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "21",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      "-shortest",
      OUTPUT_MP4,
    ],
    { stdio: "inherit" }
  );

  const stat = fs.statSync(OUTPUT_MP4);
  console.log(
    `[demo] SUCCESS! Exported ${OUTPUT_MP4} (${(stat.size / (1024 * 1024)).toFixed(2)} MB, ~${totalSec.toFixed(1)}s)`
  );
}

run().catch((err) => {
  console.error("[demo] Recording failed:", err);
  process.exit(1);
});
