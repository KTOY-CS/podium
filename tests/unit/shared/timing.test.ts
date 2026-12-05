import { describe, expect, it } from "vitest";
import {
  TIMING_PRESETS,
  curveballAt,
  formatClock,
  lightAt,
  qualifies,
  timerStatus,
} from "../../../shared/timing.js";

describe("shared/timing", () => {
  it("defines the 4 standard presets with exact green/amber/red thresholds", () => {
    expect(TIMING_PRESETS.tableTopics).toMatchObject({
      greenSec: 60,
      amberSec: 90,
      redSec: 120,
    });
    expect(TIMING_PRESETS.pitch).toMatchObject({
      greenSec: 120,
      amberSec: 150,
      redSec: 180,
    });
    expect(TIMING_PRESETS.prepared).toMatchObject({
      greenSec: 300,
      amberSec: 360,
      redSec: 420,
    });
    expect(TIMING_PRESETS.evaluation).toMatchObject({
      greenSec: 120,
      amberSec: 150,
      redSec: 180,
    });
  });

  it("transitions lightAt through none -> green -> amber -> red -> overtime", () => {
    expect(lightAt(0, "tableTopics")).toBe("none");
    expect(lightAt(59.9, "tableTopics")).toBe("none");
    expect(lightAt(60, "tableTopics")).toBe("green");
    expect(lightAt(89.9, "tableTopics")).toBe("green");
    expect(lightAt(90, "tableTopics")).toBe("amber");
    expect(lightAt(119.9, "tableTopics")).toBe("amber");
    expect(lightAt(120, "tableTopics")).toBe("red");
    expect(lightAt(150, "tableTopics")).toBe("red");
    expect(lightAt(150.1, "tableTopics")).toBe("overtime");
  });

  it("evaluates lightAt for prepared speech preset", () => {
    expect(lightAt(299, "prepared")).toBe("none");
    expect(lightAt(300, "prepared")).toBe("green");
    expect(lightAt(360, "prepared")).toBe("amber");
    expect(lightAt(420, "prepared")).toBe("red");
    expect(lightAt(451, "prepared")).toBe("overtime");
  });

  it("checks qualifies and timerStatus for tableTopics (no under-grace, 30s over-grace)", () => {
    expect(qualifies(59, "tableTopics")).toBe(false);
    expect(timerStatus(59, "tableTopics")).toBe("under");
    expect(qualifies(60, "tableTopics")).toBe(true);
    expect(timerStatus(60, "tableTopics")).toBe("ok");
    expect(qualifies(150, "tableTopics")).toBe(true);
    expect(qualifies(151, "tableTopics")).toBe(false);
    expect(timerStatus(151, "tableTopics")).toBe("over");
  });

  it("checks qualifies for pitch and prepared with 30s grace on both ends", () => {
    expect(qualifies(89, "pitch")).toBe(false);
    expect(qualifies(90, "pitch")).toBe(true);
    expect(qualifies(210, "pitch")).toBe(true);
    expect(qualifies(211, "pitch")).toBe(false);

    expect(qualifies(269, "prepared")).toBe(false);
    expect(qualifies(270, "prepared")).toBe(true);
    expect(qualifies(450, "prepared")).toBe(true);
    expect(qualifies(451, "prepared")).toBe(false);
  });

  it("formats clocks as m:ss and clamps negative or NaN values to 0:00", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(5)).toBe("0:05");
    expect(formatClock(65.9)).toBe("1:05");
    expect(formatClock(600)).toBe("10:00");
    expect(formatClock(-12)).toBe("0:00");
    expect(formatClock(Number.NaN)).toBe("0:00");
  });

  it("computes deterministic curveballAt timestamps inside the middle of the speech", () => {
    const early = curveballAt("tableTopics", () => 0);
    const late = curveballAt("tableTopics", () => 1);
    expect(early).toBeGreaterThanOrEqual(20);
    expect(late).toBeLessThan(TIMING_PRESETS.tableTopics.redSec);
    expect(late).toBeGreaterThan(early);

    const prepMid = curveballAt("prepared", () => 0.5);
    expect(prepMid).toBeGreaterThan(100);
    expect(prepMid).toBeLessThan(TIMING_PRESETS.prepared.redSec);
  });
});
