# Podium — Always-On Workspace & Engineering Rules

Podium ("Rehearse in front of a room that reacts") is a real-time multimodal public speaking studio where speakers perform with both **voice and webcam body language** in front of three expressive audience personas.

## Workspace & `/swarm` Worktree Rules
- Keep edits strictly scoped to your assigned directory/module (`shared/`, `server/`, `web/`, `tests/`, or `scripts/`) to avoid merge conflicts across parallel Git worktrees.
- Verify changes (`npm run typecheck` and `npm test`) before reporting completion.
- Never commit `.env`, API keys, credentials, or temporary build/test artifacts.
- Local machine (Windows): `scripts/check-folder.mjs` warns if the repo is inside OneDrive. In `scripts/dev.mjs`, kill child process trees on Windows using `taskkill /pid <pid> /T /F` so `.tsx` / Vite ports and files never stay locked.

---

## Stack & Folder Layout
- **Runtime & Build**: Node >= 22 (`"type": "module"`), TypeScript (`strict: true`, `moduleResolution: "Bundler"`, `jsx: "react-jsx"`), Express 4, React 18 + Vite 5 (`root: "web"`, `outDir: "../dist/web"`), Vitest + Supertest + Playwright, Zod (`import { z } from "zod/v4"`).
- **Fonts & Aesthetic**: `@fontsource/bricolage-grotesque` (display/headings) + `@fontsource/atkinson-hyperlegible` (body/transcripts/meters). Dark indigo theatre palette (`--hall: #0F1226`, `--stage: #171B36`, `--ink: #1C1F3A` on light surfaces, `--spotlight` driven by CSS `--energy`). Zero horizontal scroll down to `390px` width; always honor `prefers-reduced-motion`.
- **Layout**:
  - `shared/` — Pure TypeScript (zero DOM, zero Node/network): `personas.ts`, `scenarios.ts`, `timing.ts`, `text.ts`, `audio.ts`, `vision.ts`, `audience.ts`, `report.ts`, `schemas.ts`.
  - `server/` — Express API & Gemini integration: `index.ts`, `app.ts`, `lib/env.ts`, `lib/client.ts`, `lib/ground.ts`, `lib/post.ts`, `prompts/personas.ts`, `prompts/index.ts`, `brain/types.ts`, `brain/gemini.ts`, `brain/demo.ts`, `live/token.ts`.
  - `web/` — Vite React client: `index.html`, `src/main.tsx`, `src/App.tsx`, `src/api.ts`, `src/media/capture.ts`, `src/media/liveSession.ts`, `src/lib/sfx.ts`, `src/lib/voice.ts`, `src/components/Persona.tsx`, `src/components/AudienceRow.tsx`, `src/pages/{SetupPage,StagePage,ReviewPage}.tsx`.
  - `scripts/` — `check-folder.mjs`, `dev.mjs`, `probe.ts`, `probe-live.ts`.
  - `tests/` — `tests/unit/**/*.test.ts` (Vitest) and `tests/e2e/**/*.spec.ts` (Playwright).

---

## Gemini Family Model Architecture & SDK Rules (Mandatory)

> **CRITICAL**: Never use deprecated SDKs (`@google/generative-ai`) or legacy `gemini-1.5-*` / `gemini-2.0-*` / `gemini-2.5-*` / `gemini-3.1-flash-live-preview` models. Always use **`@google/genai` >= `3.5.0`**.

| Capability | Env Variable | Default Model ID | API Surface |
|---|---|---|---|
| **6s Multimodal Window (Audio + 3-Frame Webcam Strip)**, Topics, Curveballs, Custom Audience, Retake | `GEMINI_FAST_MODEL` | `gemini-4-hydrogen` | `ai.interactions.create` (JSON schema) |
| **Deep Grounded Speech & Body-Language Evaluation**, Reverse Grading | `GEMINI_EVAL_MODEL` | `gemini-4-argon` | `ai.interactions.create` (JSON schema) |
| **Calibrated 8-Area Rubric Scoring** (0 output tokens, calibrated probabilities) | `GEMINI_DECISION_MODEL` | `gemini-decision-1` | `ai.decisions.create` (`v1beta`) |
| **Expressive Persona Voices & Judges' Panel Banter** | `GEMINI_TTS_MODEL` | `gemini-3.8-flash-tts` | `ai.interactions.create` (`response_modalities: ["audio"]`) |
| **Low-Latency Stage Callouts / Curveball Voice** | `GEMINI_TTS_FAST_MODEL` | `gemini-3.8-flash-lite-tts` | `ai.interactions.create` (`response_modalities: ["audio"]`) |
| **Real-Time Webcam + Audio Stage Reactivity** (Proactive Audio + `NON_BLOCKING` tools) | `GEMINI_LIVE_MODEL` | `gemini-3.8-live` | `ai.live.connect` (`v1beta` WebSocket) |
| **Live Hot-Seat Q&A Pushback** (background reasoning + spoken fillers) | `GEMINI_LIVE_THINKING_MODEL` | `gemini-3.8-live-extended-thinking` | `ai.live.connect` (`v1beta` WebSocket) |
| **Streaming Verbatim Filler & Live Captions** (optional fast caption track) | `GEMINI_TRANSCRIBE_MODEL` | `gemini-3.5-transcribe-live` | `ai.live.connect` (`verbatim` mode) |

---

## The 22 Engineering Lessons (Follow Strictly)

1. **Lesson 1 — Complete WAV Clips, Never MediaRecorder Chunks**: Cut 6 s speech windows from raw `AudioWorklet` PCM (`1024`-sample frames, `ScriptProcessor` fallback), downsampled to `16 kHz` mono `Int16` with a valid 44-byte `RIFF....WAVE` header (`encodeWav`). Skip tail clips `< 0.5 s`. Chunk `Uint8Array` → base64 conversion so `String.fromCharCode` never overflows the call stack.
2. **Lesson 2 — One Clock (Audio Clock)**: Drive window boundaries, filler timestamps, pause tracking, and the Review SVG timeline from `audioContext.currentTime` / sample counts (`durationSec`). `?speed=N` scales *only* `timerSec` (the timing lamp + Timer qualification badge), never real timestamps.
3. **Lesson 3 — Mic Constraints Keep Fillers Intact**: Request `{ echoCancellation: true, noiseSuppression: false, autoGainControl: true }` (unless Live speaker output is active without headphones, where echo cancellation protects against self-interruption). Aggressive browser `noiseSuppression` clips quiet `"um"` and `"uh"` sounds.
4. **Lesson 4 — Adaptive `VoiceActivity` Calibration**: `noiseFloorDb` starts `null`, takes its first reading, adapts slowly downward/upward during quiet frames, and ignores speech during the first `400 ms` unless seeded via `seedFloor(db)` captured during the 3-2-1 countdown. Record pauses `>= 1.5 s` only *after* `firstSpeechMs`. `finish()` closes any open pause.
5. **Lesson 4B — Dual-Speed Webcam Body Acting (`MotionActivity` + 3-Frame Storyboard Strip)**:
   - **0 ms Local Physics (`shared/vision.ts`)**: Sample a tiny `32x24` grayscale grid from the webcam `<video>` at `4 Hz`. Compute `motionEnergy` (frame-to-frame delta, distinguishing `< 0.015` frozen statue, `0.04–0.22` expressive gesturing, `> 0.35` frantic pacing) and `framePresence` (upper-body center & scale to detect **leaning into the mic/camera** vs drifting off-frame).
   - **Semantic Body Cues (3-Frame Strip)**: Instead of 1 static frame per 6 s window, composite **3 frames (`t+1s`, `t+3s`, `t+5s`) side-by-side into one `720x180` JPEG storyboard strip** (`quality: 0.72`). One image token budget lets `gemini-4-hydrogen` see *gestures across time* (`open_arms`, `finger_count`, `lean_in`, `dramatic_act_out`, `reading_notes`, `crossed_arms`, `touching_face`, `off_frame`).
6. **Lesson 5 — Body Size Limits**: Mount `express.json({ limit: "40mb" })` before all routes so full-speech WAV payloads on `/api/evaluate` never trigger accidental 413s; return a clean JSON message if exceeded.
7. **Lesson 6 — Non-Blocking Window Pipeline**: Max `3` `/api/window` requests in flight, `15 s` client timeout, never `await` network calls inside the `requestAnimationFrame` loop. On brain failure, `/api/window` returns `HTTP 200` with `fallbackWindow` + `error` string so the stage never freezes; ignore out-of-order reactions for older clips while still keeping their transcripts/fillers.
8. **Lesson 7 — Audience State Machine & Positive Micro-Cues**:
   - Clamp attention `0..100` (initial: `tan: 50`, `mei: 55`, `rose: 65`); mood dwell minimum `3.0 s` unless overridden by `|delta| >= 12`, a landed joke, or a signature `dramatic_act_out` gesture.
   - Stagger incoming bubbles by `1.4 s`, max `2` bubbles visible simultaneously.
   - **Instant Positive Micro-Cues in `tick()`**:
     - *Power Beat*: vocal emphasis followed by a clean `1.8–3.0 s` deliberate pause makes `tan` nod approvingly (`engaged`).
     - *Expressive Gesture + Good Pace (`120–170 WPM` + `motionEnergy` in `0.05–0.22`)* gently lifts `rose` and warms `--energy`.
     - *Stage Whisper Lean-In* (low speaking dB + camera `lean_in`) pulls all three forward into `lean` and hushes room murmur.
   - **Negative Local Rules** (max 1 local bubble per `12 s` per persona): pause `> 4 s` drains Mei & Tan; pause `> 6 s` puts Mei on her phone (`"Is that the end?"`); `wpm > 185` after `20 s` confuses Tan (`"Slow down—losing you."`); `wpm < 95` bores Mei (`"Pick up the pace?"`); `>= 3` fillers in `10 s` makes Tan sceptical (`"Um. Again."`); `frozenStatue > 15 s` with camera on makes Mei bored (`"Move a little!"`).
9. **Lesson 8 — Glanceable Stage Bubbles vs. Full Inner Monologue**:
   - On stage, trim visible `stageBubble` text to **at most 5 words** + a mood/gesture badge so speakers read the room in peripheral vision without stumbling.
   - Store the full `innerThought` (up to 14 words) in window history so the Review Timeline unlocks *"What the Room Was Secretly Thinking"*.
10. **Lesson 9 — Filler & Word-of-Day Reconciliation**: Prompt Gemini for verbatim transcription keeping `"um, uh, er, ah, hmm"` AND run deterministic `countSoundFillers()` + `countWordUses()` in `postWindow()`, taking the reconciled union (clamping timestamps to `[windowStart, windowEnd]`) and blocking `jokeLanded` on silent clips.
11. **Lesson 10 — Strict Quote Grounding**: Every evaluation note quote is checked against the real timed transcript via `coverage(quote, windowText) >= 0.7`. Re-anchor timestamps to the matching window; if a quote was hallucinated (`coverage < 0.7`), increment `droppedClaims` and strip/demote the unverified quote.
12. **Lesson 11 — Code Does the Arithmetic**: Timer qualification, WPM, pause counts, Ah-Counter totals, Peak Moment / Cliff Moment jumps, and Reverse Evaluation score math are computed in pure TypeScript (`shared/report.ts`), optionally paired with `gemini-decision-1` calibrated rubric scores—never freehand LLM arithmetic.
13. **Lesson 12 — Structured JSON via Interactions API**: Use `ai.interactions.create({ model, system_instruction, input, response_format: { type: "text", mime_type: "application/json", schema } })` with `AbortSignal.timeout`. Validate `interaction.output_text` with Zod; retry once feeding back the Zod error; throw `SchemaError` after retry. If a model rejects `thinking_config`, retry without it and memoize.
14. **Lesson 13 — Gemini 3.8 Expressive TTS**: Use `gemini-3.8-flash-tts` (or `gemini-3.8-flash-lite-tts` for fast stage callouts). Pass sustained delivery in `annotations: [{ type: "speech_metadata", speaker: voice, style }]` and point-in-time human vocalizations inline in angle brackets (`<throat-clearing>`, `<sigh>`, `<laugh>`, `<breath>`, `<short pause>`). Unary responses already return `audio/wav` (`24 kHz` mono 16-bit PCM); only wrap with `pcmBytesToWav` if `mime_type` starts with `audio/l16`.
15. **Lesson 14 — Browser `speechSynthesis` Fallback**: On `/api/tts` `204` or network error, await `voiceschanged` (with a `600 ms` timeout fallback) and speak using the persona's fallback `pitch` and `rate`; strip `<...>` vocal tags before passing text to `speechSynthesis`. `speak()` must never reject.
16. **Lesson 15 — WebM Replay Duration Fix**: Browser `MediaRecorder` WebM blobs often report `Infinity` duration; seek to `1e101` on `loadedmetadata` and reset to `0` on `timeupdate` (or fall back to `durationSec` from the audio clock) so clicking timeline chips always seeks accurately.
17. **Lesson 16 — Mirror Stage, Never Mirror Replay**: Mirror the live stage `<video>` (`scaleX(-1)`) so moving left/right feels like a mirror while acting, but render the Review `<video>` un-mirrored so gestures and text read naturally.
18. **Lesson 17 — Live API (`gemini-3.8-live` & `gemini-3.8-live-extended-thinking`) Rules**:
    - Mint short-lived ephemeral tokens on `/api/live-token` (`v1beta` `authTokens.create`) or relay via `/ws/live`—never expose `GEMINI_API_KEY` to the browser.
    - `responseModalities` must be `["AUDIO"]` only (enable `inputAudioTranscription` and `outputAudioTranscription` for live captions).
    - Do **not** pass `thinking_config` to `gemini-3.8-live` (interleaved reasoning and proactive audio are built in). On `gemini-3.8-live-extended-thinking`, set `thinkingConfig: { thinkingLevel: "low" }`, declare all tools with `behavior: "NON_BLOCKING"`, and track `message.interactionStatus` (`"IN_PROGRESS"` vs `"IDLE"`).
    - Send mic PCM on `{ audio }`, webcam JPEG frames (`1 fps` + motion bursts) on `{ video }`, and text on `{ text }` inside `sendRealtimeInput` (never use deprecated `media`).
19. **Lesson 18 — Skipped Optional Steps Are Never Penalized**: Skipping Q&A clears `question` so `/api/evaluate` does not grade Q&A; camera-off sessions omit body-language penalties and grade vocal presence instead.
20. **Lesson 19 — Graceful Degradation Everywhere**: No Gemini key → automatic `DemoBrain` with scripted audio/body reactions. Live WebSocket > 5 s → seamless fallback to `gemini-3.8-flash-tts` + window clips.
21. **Lesson 20 — Centralized Client (`server/lib/client.ts`)**: Instantiate `new GoogleGenAI({ apiKey, apiVersion: env.GEMINI_API_VERSION || "v1beta" })` in exactly one file and inject a minimal interface into `GeminiBrain` so unit tests run 100% offline with fakes.
