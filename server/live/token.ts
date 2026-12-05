import type http from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  BODY_ACTS,
  MOODS,
  PERSONA_IDS,
  type LiveTokenRequest,
  type LiveTokenResponse,
} from "../../shared/schemas.js";
import type { GenAIClientLike } from "../lib/client.js";
import type { PodiumEnv } from "../lib/env.js";
import {
  liveHotseatInstruction,
  liveStageInstruction,
} from "../prompts/index.js";
import { personaInfo } from "../prompts/personas.js";

export interface LiveTokenDeps {
  client?: GenAIClientLike;
  env: Pick<PodiumEnv, "GEMINI_LIVE_MODEL" | "GEMINI_LIVE_THINKING_MODEL">;
}

export function buildLiveConnectConfig(
  req: LiveTokenRequest,
  env: Pick<PodiumEnv, "GEMINI_LIVE_MODEL" | "GEMINI_LIVE_THINKING_MODEL">
): { model: string; config: Record<string, unknown> } {
  if (req.mode === "hotseat") {
    const personaId = req.personaId ?? "tan";
    const info = personaInfo(req.audienceProfile);
    const voiceName = info[personaId].voice;
    const instruction = liveHotseatInstruction({
      personaId,
      topic: req.topic,
      transcript: req.transcript ?? "",
      openingQuestion:
        req.openingQuestion ??
        "What is the single most concrete takeaway you want us to remember?",
      audienceProfile: req.audienceProfile,
    });

    return {
      model: env.GEMINI_LIVE_THINKING_MODEL,
      config: {
        responseModalities: ["AUDIO"],
        systemInstruction: { parts: [{ text: instruction }] },
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        thinkingConfig: { thinkingLevel: "low" },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
    };
  }

  // Stage mode: gemini-3.8-live (Lesson 17: NO thinkingConfig, NON_BLOCKING tool)
  const instruction = liveStageInstruction(req.topic, req.audienceProfile);
  return {
    model: env.GEMINI_LIVE_MODEL,
    config: {
      responseModalities: ["AUDIO"],
      systemInstruction: { parts: [{ text: instruction }] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [
        {
          functionDeclarations: [
            {
              name: "emit_stage_reaction",
              description:
                "Emit live audience persona mood updates, attention deltas, and <=5 word stage bubbles based on speaker audio and webcam body language.",
              behavior: "NON_BLOCKING",
              parameters: {
                type: "OBJECT",
                properties: {
                  bodyAct: { type: "STRING", enum: [...BODY_ACTS] },
                  eyeContact: { type: "BOOLEAN" },
                  jokeLanded: { type: "BOOLEAN" },
                  reactions: {
                    type: "ARRAY",
                    items: {
                      type: "OBJECT",
                      properties: {
                        personaId: { type: "STRING", enum: [...PERSONA_IDS] },
                        delta: { type: "INTEGER" },
                        mood: { type: "STRING", enum: [...MOODS] },
                        stageBubble: { type: "STRING" },
                      },
                      required: ["personaId", "delta", "mood", "stageBubble"],
                    },
                  },
                },
                required: ["reactions"],
              },
            },
          ],
        },
      ],
    },
  };
}

/**
 * Lesson 17: Mint short-lived ephemeral token via authTokens.create,
 * falling back cleanly to /ws/live relay path when unavailable.
 */
export async function mintLiveToken(
  req: LiveTokenRequest,
  deps: LiveTokenDeps
): Promise<LiveTokenResponse> {
  const { model, config } = buildLiveConnectConfig(req, deps.env);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  if (deps.client?.authTokens) {
    try {
      const token = await deps.client.authTokens.create({
        config: {
          uses: 1,
          expireTime: expiresAt,
          liveConnectConstraints: {
            model,
            config,
          },
        },
      });
      if (token?.name) {
        return {
          token: token.name,
          model,
          expiresAt: token.expireTime ?? expiresAt,
        };
      }
    } catch {
      // Fall through to WebSocket relay fallback
    }
  }

  return {
    wsRelayPath: "/ws/live",
    model,
    expiresAt,
  };
}

interface LiveSessionLike {
  sendRealtimeInput?(input: Record<string, unknown>): void;
  sendToolResponse?(input: Record<string, unknown>): void;
  close?(): void;
}

/**
 * Attaches `/ws/live` WebSocket relay fallback onto an HTTP server.
 * Browser sends an initial `{ type: "init", ...LiveTokenRequest }` frame,
 * then streams `{ type: "audio", data, mimeType }`, `{ type: "video", data, mimeType }`,
 * or `{ type: "text", text }` frames without ever seeing GEMINI_API_KEY.
 */
export function attachLiveRelay(
  server: http.Server,
  deps: LiveTokenDeps
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const pathname = new URL(
      request.url ?? "/",
      "http://localhost"
    ).pathname;
    if (pathname !== "/ws/live") {
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  });

  wss.on("connection", (ws: WebSocket) => {
    let liveSession: LiveSessionLike | null = null;

    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;

        if (msg.type === "init") {
          if (!deps.client?.live) {
            ws.send(
              JSON.stringify({
                type: "error",
                error: "Live API is unavailable in demo mode.",
              })
            );
            ws.close(1011, "Live API unavailable");
            return;
          }

          const initReq: LiveTokenRequest = {
            mode: msg.mode === "hotseat" ? "hotseat" : "stage",
            personaId:
              msg.personaId === "tan" ||
              msg.personaId === "mei" ||
              msg.personaId === "rose"
                ? msg.personaId
                : undefined,
            topic: typeof msg.topic === "string" ? msg.topic : "Impromptu speech",
            transcript:
              typeof msg.transcript === "string" ? msg.transcript : undefined,
            openingQuestion:
              typeof msg.openingQuestion === "string"
                ? msg.openingQuestion
                : undefined,
          };

          const { model, config } = buildLiveConnectConfig(initReq, deps.env);

          liveSession = (await deps.client.live.connect({
            model,
            config,
            callbacks: {
              onopen: () => {
                if (ws.readyState === ws.OPEN) {
                  ws.send(JSON.stringify({ type: "ready", model }));
                }
              },
              onmessage: (serverMsg: unknown) => {
                if (ws.readyState === ws.OPEN) {
                  ws.send(
                    JSON.stringify({ type: "serverMessage", data: serverMsg })
                  );
                }
              },
              onerror: (err: unknown) => {
                if (ws.readyState === ws.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: "error",
                      error:
                        err instanceof Error ? err.message : "Live session error",
                    })
                  );
                }
              },
              onclose: () => {
                if (ws.readyState === ws.OPEN) {
                  ws.close();
                }
              },
            },
          })) as LiveSessionLike;
          return;
        }

        if (!liveSession?.sendRealtimeInput) return;

        if (msg.type === "audio" && typeof msg.data === "string") {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType:
                typeof msg.mimeType === "string"
                  ? msg.mimeType
                  : "audio/pcm;rate=16000",
            },
          });
        } else if (msg.type === "video" && typeof msg.data === "string") {
          liveSession.sendRealtimeInput({
            video: {
              data: msg.data,
              mimeType:
                typeof msg.mimeType === "string" ? msg.mimeType : "image/jpeg",
            },
          });
        } else if (msg.type === "text" && typeof msg.text === "string") {
          liveSession.sendRealtimeInput({ text: msg.text });
        } else if (
          msg.type === "toolResponse" &&
          liveSession.sendToolResponse &&
          msg.payload
        ) {
          liveSession.sendToolResponse(msg.payload as Record<string, unknown>);
        }
      } catch (err) {
        if (ws.readyState === ws.OPEN) {
          ws.send(
            JSON.stringify({
              type: "error",
              error: err instanceof Error ? err.message : "Relay message error",
            })
          );
        }
      }
    });

    ws.on("close", () => {
      try {
        liveSession?.close?.();
      } catch {
        // ignore close errors
      }
      liveSession = null;
    });
  });

  return wss;
}
