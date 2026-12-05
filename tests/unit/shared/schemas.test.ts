import { describe, expect, it } from "vitest";
import {
  AudienceProfileZ,
  WindowModelZ,
  toGeminiSchema,
} from "../../../shared/schemas.js";

describe("shared/schemas", () => {
  it("converts Zod schemas to Gemini JSON schema without $schema", () => {
    const schema = toGeminiSchema(WindowModelZ);
    expect(schema).not.toHaveProperty("$schema");
    expect(schema).toHaveProperty("properties");
  });

  it("rejects duplicate slots or bad hex colors in AudienceProfileZ", () => {
    const validPersona = (slot: "tan" | "mei" | "rose") => ({
      slot,
      name: `Listener ${slot}`,
      role: "Panelist",
      wants: "Clear stories",
      loses: "Rambling",
      sheet: "Short sheet",
      voice: "Charon" as const,
      colors: { top: "#2E3B6E", accent: "#E8B94F", hair: "#1F2233" },
    });

    expect(
      AudienceProfileZ.safeParse({
        room: "Investor pitch",
        personas: [
          validPersona("tan"),
          validPersona("mei"),
          validPersona("rose"),
        ],
      }).success
    ).toBe(true);

    expect(
      AudienceProfileZ.safeParse({
        room: "Duplicate slot",
        personas: [
          validPersona("tan"),
          validPersona("tan"),
          validPersona("rose"),
        ],
      }).success
    ).toBe(false);

    const badHex = validPersona("mei");
    badHex.colors.top = "blue";
    expect(
      AudienceProfileZ.safeParse({
        room: "Bad hex",
        personas: [validPersona("tan"), badHex, validPersona("rose")],
      }).success
    ).toBe(false);
  });
});
