# Podium — Build & `/swarm` Playbook

All always-on engineering rules live in `AGENTS.md`, and all prompts, personas, webcam body-acting enums, and Gemini 3.8 audio styles live in `docs/gemini-prompts.md`.

## Pre-Flight (2 minutes)
1. Copy `.env.example` to `.env` and paste your `GEMINI_API_KEY` from Google AI Studio (all current Gemini 4 & Gemini 3.8 model IDs are already pre-filled).
2. Choose **Fast Track (`/swarm` in 3 Waves)** for parallel multi-agent execution in Git worktrees, or **Sequential Track** for step-by-step single-agent prompts.

---

## Fast Track: Build Podium in 3 `/swarm` Waves

Because `/swarm` workers run concurrently in isolated Git worktrees, lock the scaffold + shared contract first (Wave 1), fan out independent layers in parallel (Wave 2), then assemble the interactive pages and E2E verification (Wave 3).

### Wave 1 — Foundation & Shared Contracts (Single Agent or `/plan`, ~15 min)
```text
Read AGENTS.md and docs/gemini-prompts.md first.
Scaffold the Podium repo and lock the shared contract so parallel /swarm workers can build without merge conflicts:
1. package.json ("type": "module"), tsconfig.json, vitest.config.ts, web/vite.config.ts, Dockerfile, .dockerignore, .gcloudignore, scripts/check-folder.mjs, scripts/dev.mjs (with Windows taskkill /T /F cleanup).
2. shared/schemas.ts: complete Zod v4 schemas + TypeScript types for WindowRequest (with 3-frame webcam strip & motionSummary), WindowModel (with bodyAct, bodyNote, eyeContact, stageBubble, innerThought), ScenarioId, AudienceProfile, TopicModel, CurveballModel, QuestionRequest/Model, EvaluateRequest/EvaluationModel (8 AREAS + Peak/Cliff moments), GradeRequest/Model, TtsRequest, and LiveTokenRequest.
3. Minimal server/lib/env.ts + server/app.ts (/api/health) + server/index.ts + web shell ("Podium" on --hall) + 1 passing health test.
Verify npm run typecheck and npm test pass, then commit to main so /swarm worktrees inherit the foundation.
```

### Wave 2 — Core Engine Fan-Out (`/swarm`, ~25 min)
Paste directly with `/swarm`:
```text
/swarm Build Podium's three independent core layers in parallel following AGENTS.md and docs/gemini-prompts.md, keeping each worker strictly inside its own directory:

1. Worker shared-engine (owns shared/ and tests/unit/shared/):
   Implement personas.ts, scenarios.ts (4 scenario rooms: Classic Club, Seed Pitch, Hot Seat, Keynote Toast), timing.ts, text.ts, audio.ts (16kHz WAV encoder, adaptive VoiceActivity, rolling dB dynamic range for monotone detection), vision.ts (32x24 luma grid MotionActivity for 0ms gestureEnergy, frozenStatue detection, and lean_in framing), audience.ts (state machine with 5-word stageBubble vs innerThought, positive Power-Beat nod & lean micro-cues, negative local rules), and report.ts (timer, Ah-Counter, Peak Moment & Cliff Drop auto-finder, timed transcript). Write 60+ unit tests.

2. Worker server-brain (owns server/, scripts/probe.ts, scripts/probe-live.ts, and tests/unit/server/):
   Implement server/lib/client.ts (@google/genai >= 3.5.0 on v1beta), prompts/personas.ts & prompts/index.ts, GeminiBrain (gemini-4-hydrogen for /api/window with audio + 3-frame strip, topics, physical/verbal curveballs, custom audience; gemini-4-argon + optional gemini-decision-1 calibrated rubric for /api/evaluate; gemini-3.8-flash-tts & gemini-3.8-flash-lite-tts with speech_metadata.style + <angle-bracket> vocal tags), DemoBrain (10-clip scripted speech with body acts, jokes, fillers), ground.ts & post.ts, live/token.ts (ephemeral token + /ws/live fallback for gemini-3.8-live & gemini-3.8-live-extended-thinking), and all Express routes in app.ts. Write full unit + supertest suites and probe scripts.

3. Worker stage-kit (owns web/src/components/ and web/src/lib/):
   Build Persona.tsx (9 expressive poses including lean, laugh, phone, hand, clap, nod + mouth animation + custom color overrides), AudienceRow.tsx (back-row silhouettes, 5-word stage bubbles with mood/body badges, attention bars, prefers-reduced-motion), web/src/lib/sfx.ts (Web Audio card clicks, chime, whoosh, applause, and room-energy crowd murmur), and web/src/lib/voice.ts (/api/tts player + speechSynthesis fallback stripping <...> tags).

Have a verifier run npm run typecheck and npm test across the merged result.
```
**Check after Wave 2:** Run `npm test` and `npm run probe` (with your real `GEMINI_API_KEY`) to confirm verbatim filler detection, character reactions, and Gemini 3.8 TTS audio.

### Wave 3 — Stage, Webcam Live Mode, Review Finale & Polish (`/swarm`, ~30 min)
```text
/swarm Build Podium's interactive frontend pages, Live multimodal integration, and E2E smoke test following AGENTS.md and docs/gemini-prompts.md:

1. Worker media-and-stage (owns web/src/media/, web/src/api.ts, and web/src/pages/StagePage.tsx):
   Build capture.ts (AudioWorklet 16kHz 6s WAV windows, 4Hz 32x24 MotionActivity, and 720x180 3-frame webcam storyboard strip composer) + liveSession.ts (gemini-3.8-live stage backchannel & emit_stage_reaction non-blocking tool + gemini-3.8-live-extended-thinking Hot-Seat Q&A streaming 16kHz PCM + 1fps webcam frames with automatic fallback). Build StagePage with 3-2-1 noise-floor calibration, physical/verbal Curveball banner, mirrored webcam preview with live voice + gesture energy bars, peripheral meters (Pace, Pause, Fillers, Key Phrase, Vocal Variety), applause, and Live Raised-Hand Hot-Seat Q&A.

2. Worker review-and-panel (owns web/src/pages/ReviewPage.tsx and web/src/components/JudgesPanel.tsx):
   Build the Judges' Panel Finale overlay (spotlight dims to each persona in turn speaking their verdict with animated mouth + <laugh>/<sigh>/<throat-clearing> TTS, then score dial count-up + Skip button) leading into ReviewPage: un-mirrored video replay with WebM duration fix, multi-track SVG timeline (3 attention curves, vocal energy wave, pause bands, filler ticks, body-act icons, inner-monologue hover/reveal, numbered grounded note chips), one-click "Peak Moment" & "Lost the Room" jump buttons + Take Two ("Fix this moment"), deterministic Role Reports, and 8-area scorecard.

3. Worker setup-and-e2e (owns web/src/pages/SetupPage.tsx, web/src/App.tsx, tests/e2e/, and README.md):
   Build SetupPage with the 4 one-click Scenario Rooms (Classic Club, Seed Pitch, Hot Seat, Keynote Toast), Custom Audience builder ("Who are you speaking to?"), mic + webcam framing check, toggles (Curveball, Hot-Seat Q&A, Camera Body-Acting, Live Room Audio), 390px mobile responsiveness, and Playwright smoke test (--use-fake-ui-for-media-stream --use-fake-device-for-media-stream) covering Setup -> Stage (?speed=4) -> Q&A -> Judges' Panel -> Review.
```

---

## Sequential Track (Step-by-Step Prompts)

If you prefer pasting one prompt at a time instead of `/swarm`:
1. **Prompt 1 — Foundation & Cloud Run Skeleton** (Wave 1 prompt above + initial Cloud Run deploy).
2. **Prompt 2 — Shared Audio, Webcam `MotionActivity`, Scenarios & Audience State Machine** (`shared/*` + 60+ Vitest unit tests).
3. **Prompt 3 — Server Brain (`gemini-4-hydrogen`, `gemini-4-argon`, `gemini-decision-1`, `gemini-3.8-flash-tts`), Grounding & `npm run probe`**.
4. **Prompt 4 — `capture.ts` (16 kHz WAV + `720x180` 3-Frame Webcam Strip + `MotionActivity`) & `StagePage`**.
5. **Prompt 5 — Illustrated SVG `Persona.tsx`, 9 Poses & Glanceable Stage Bubbles**.
6. **Prompt 6 — Physical/Verbal Curveballs, Applause & Live Webcam Hot-Seat Q&A (`gemini-3.8-live` / `gemini-3.8-live-extended-thinking`)**.
7. **Prompt 7 — Judges' Panel Finale + Grounded `ReviewPage` + Peak/Cliff Jumpers + Take Two**.
8. **Prompt 8 — `SetupPage` (4 Scenario Rooms + Custom Audience Builder) & `390px` Polish**.
9. **Prompt 9 — Playwright E2E Smoke Test, Cloud Run Production Deploy & Judge Proof**.
