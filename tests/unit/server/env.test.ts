import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getEnv, loadEnv, parseEnvText } from "../../../server/lib/env.js";

describe("server/lib/env", () => {
  it("strips UTF-8 BOM, handles CRLF Notepad files, and unquotes values", () => {
    const raw =
      '\uFEFF# Comment line\r\nGEMINI_API_KEY="abc-123"\r\nGEMINI_FAST_MODEL=gemini-4-hydrogen\r\nPORT=9090\r\n';
    const parsed = parseEnvText(raw);
    expect(parsed.GEMINI_API_KEY).toBe("abc-123");
    expect(parsed.GEMINI_FAST_MODEL).toBe("gemini-4-hydrogen");
    expect(parsed.PORT).toBe("9090");
  });

  it("lets real environment variables win over .env file entries", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "podium-env-"));
    const envFile = path.join(tmpDir, ".env");
    fs.writeFileSync(
      envFile,
      "\uFEFFGEMINI_FAST_MODEL=from-file\r\nPORT=9999\r\n",
      "utf8"
    );

    const target: Record<string, string | undefined> = {
      GEMINI_FAST_MODEL: "from-real-env",
    };

    loadEnv(envFile, target);
    expect(target.GEMINI_FAST_MODEL).toBe("from-real-env");
    expect(target.PORT).toBe("9999");

    const env = getEnv(target);
    expect(env.GEMINI_FAST_MODEL).toBe("from-real-env");
    expect(env.PORT).toBe(9999);
    expect(env.GEMINI_TTS_MODEL).toBe("gemini-3.8-flash-tts");
    expect(env.GEMINI_LIVE_MODEL).toBe("gemini-3.8-live");

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
