# Podium — Multimodal AI Stage & Audience Studio

Rehearse pitches, speeches, interviews, and toasts in front of a three-person illustrated room that **hears every hesitation and watches your body language in real time**.

## Key Architecture
- **Dual-Speed Voice & Webcam Reactivity**: Instant `0 ms` browser telemetry (`VoiceActivity` + `32x24` `MotionActivity` gesture/lean-in tracking) paired with 6-second `16 kHz` WAV + `720x180` 3-frame webcam storyboard strips analyzed by **`gemini-4-hydrogen`**, plus real-time bidirectional webcam + native audio streaming via **`gemini-3.8-live`** & **`gemini-3.8-live-extended-thinking`**.
- **Expressive Character Voices**: **`gemini-3.8-flash-tts`** (`speech_metadata.style` + inline `<throat-clearing>`, `<laugh>`, `<sigh>`, `<short pause>` vocal tags) powers the **Judges' Panel Finale**, curveballs, and character questions.
- **Grounded Coaching & Calibrated Scoring**: **`gemini-4-argon`** + **`gemini-decision-1`** evaluate full speeches, with deterministic quote verification (`droppedClaims`) and code-computed WPM, filler, and pause metrics.

## Documentation Map
- [AGENTS.md](AGENTS.md) — Always-on stack, model rules, and the 22 engineering lessons.
- [docs/gemini-prompts.md](docs/gemini-prompts.md) — Persona sheets, 4 Scenario Rooms, webcam `bodyAct` taxonomy, and Gemini 4 / 3.8 prompts.
- [docs/build-prompts.md](docs/build-prompts.md) — Fast-track 3-Wave `/swarm` build playbook and sequential prompts.
