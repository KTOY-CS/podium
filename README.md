# Podium — Rehearse in front of a room that reacts

**Podium** is a real-time multimodal public speaking studio where founders, interviewees, and Toastmasters speakers rehearse with both **voice and webcam body language** in front of three expressive illustrated audience personas who lean in, laugh, take notes, or reach for their phones in real time. Pick from **8 one-click scenario rooms** (*Classic Club*, *Google Hackathon*, *The Seed Pitch*, *The Hot Seat*, *The Big Room*, *Executive Boardroom*, *The Classroom*, *Live Press*), choose from **5 practice formats**, or generate any custom audience on demand.

## What Gemini Handles
- **`gemini-4-hydrogen` (Interactions API):** Processes 4-second `16 kHz` WAV audio clips paired with `720×180` 3-frame webcam storyboard strips to transcribe speech verbatim (keeping vocalized fillers and verbal crutches), classify physical body acting (`open_arms`, `finger_count`, `lean_in`, `dramatic_act_out`, `reading_notes`, etc.), generate in-character audience reactions, create topics/curveballs/custom audiences, rewrite *Take Two* passages, and deliver fast Toastmasters CRC evaluations.
- **`gemini-decision-1` (Decisions API, `v1beta`):** Runs in parallel during post-speech evaluation to calibrate the 8-area rubric scorecard with `0` output tokens.
- **`gemini-3.8-flash-tts` & `gemini-3.8-flash-lite-tts`:** Powers distinct, gender-matched expressive voices for the **Judges' Panel Finale**, raised-hand Q&A, and curveball callouts using `speech_metadata` and inline vocal tags (`<throat-clearing>`, `<sigh>`, `<laugh>`, `<short pause>`).
- **`gemini-3.8-live` & `gemini-3.8-live-extended-thinking` (Live API):** Enables real-time bidirectional webcam + audio stage reactivity and Hot-Seat Q&A pushback over WebSockets (with automatic ephemeral tokens / `/ws/live` relay and graceful fallback).

## The Hard Part & How It's Verified
1. **Accurate Real-Time & Post-Speech Filler Counting:** Browser noise suppression clips quiet *"um"* and *"uh"* sounds, and LLMs routinely clean up hesitations. Podium disables browser `noiseSuppression`, cuts clean `16 kHz` PCM WAV clips from `AudioWorklet`, prompts Gemini for verbatim transcripts, and reconciles deterministic regex counts (`um`, `uh`, `er`, `ah`, `hmm`, `you know`, `basically`, `actually`, `literally`, `sort of`, `kind of`, `i mean`) against Gemini's audio-detected fillers—verified by unit tests in `tests/unit/shared/text.test.ts` and `tests/unit/server/post.test.ts`.
2. **Zero Hallucinated Evaluation Quotes:** Every coaching note quote in the Toastmasters Evaluation Report (*What You Did Right · What Can Be Improved · Challenge Yourself Next Speech*) is verified against the recorded timed transcript via `coverage(quote, windowText) >= 0.7` in `server/lib/ground.ts`; unmatched quotes are stripped and transparently counted in `droppedClaims`.
3. **Automated Test Suite:** `89` Vitest unit and Supertest API tests verify audio/VAD calibration, webcam `MotionActivity`, audience state transitions, quote grounding, Gemini schema retries, and Express routes offline.

## Run, Test & Deploy

### Prerequisites
- Node.js `>= 22`
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/) (or run in offline Demo Mode with `PODIUM_DEMO=1`)

### Local Development
```bash
cp .env.example .env   # add your GEMINI_API_KEY
npm install
npm run dev            # API on :8080, Vite UI on http://localhost:5173
```
*(Add `?speed=4` to test Toastmasters timing cards and the end-of-time bell 4× faster, or `PODIUM_DEMO=1` to run offline without API calls.)*

### Verify & Build
```bash
npm run typecheck
npm test
npm run build
npm start              # serves built app on http://localhost:8080
```

### Environment Variables (see `.env.example`)
| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | *(required for live mode)* | Gemini Developer API key (never committed) |
| `GEMINI_FAST_MODEL` | `gemini-4-hydrogen` | 4s audio+webcam windows, topics, curveballs, retake |
| `GEMINI_EVAL_MODEL` | `gemini-4-hydrogen` | Post-speech Toastmasters CRC evaluation |
| `GEMINI_DECISION_MODEL` | `gemini-decision-1` | Calibrated 8-area rubric scoring |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-tts` | Expressive persona & Judges' Panel voices |
| `GEMINI_TTS_FAST_MODEL` | `gemini-3.8-flash-lite-tts` | Low-latency stage callouts & curveballs |
| `GEMINI_LIVE_MODEL` | `gemini-3.8-live` | Real-time webcam + audio stage watcher |
| `GEMINI_LIVE_THINKING_MODEL` | `gemini-3.8-live-extended-thinking` | Live Hot-Seat Q&A pushback |
| `GEMINI_API_VERSION` | `v1beta` | Unlocks Voices, Decisions API, and Live ephemeral tokens |
| `PORT` | `8080` | HTTP server port (Cloud Run compatible) |
| `PODIUM_DEMO` | `0` | Set to `1` to force offline Demo Mode |

### Deploy to Google Cloud Run
```bash
gcloud run deploy podium \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --set-env-vars "GEMINI_FAST_MODEL=gemini-4-hydrogen,GEMINI_EVAL_MODEL=gemini-4-hydrogen,GEMINI_DECISION_MODEL=gemini-decision-1,GEMINI_TTS_MODEL=gemini-3.8-flash-tts,GEMINI_TTS_FAST_MODEL=gemini-3.8-flash-lite-tts,GEMINI_LIVE_MODEL=gemini-3.8-live,GEMINI_LIVE_THINKING_MODEL=gemini-3.8-live-extended-thinking,GEMINI_API_VERSION=v1beta,GEMINI_API_KEY=YOUR_KEY"
```

## Privacy Note
Short audio clips and 3-frame webcam strips are sent to the Gemini API solely to generate real-time audience reactions and your post-speech evaluation. **Podium stores nothing on the server**—your replay recording stays strictly in local browser memory and is cleared when you leave or start a new session.

## License
[MIT](LICENSE)
