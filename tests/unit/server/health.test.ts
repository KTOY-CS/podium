import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../server/app.js";
import { DemoBrain } from "../../../server/brain/demo.js";

describe("GET /api/health", () => {
  it("returns ok and current brain mode", async () => {
    const app = createApp({ brain: new DemoBrain() });
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, mode: "demo" });
  });

  it("returns JSON 404 for unknown /api paths", async () => {
    const app = createApp({ brain: new DemoBrain() });
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "API route not found." });
  });
});
