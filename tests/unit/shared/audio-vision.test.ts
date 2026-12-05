import { describe, expect, it } from "vitest";
import {
  DB_FLOOR,
  VoiceActivity,
  concatInt16,
  downsample,
  encodeWav,
  floatToInt16,
  pcmBytesToWav,
  rms,
  rollingDynamicRangeDb,
  toDb,
  wordsPerMinute,
} from "../../../shared/audio.js";
import {
  MotionActivity,
  VISION_GRID_HEIGHT,
  VISION_GRID_SIZE,
  VISION_GRID_WIDTH,
} from "../../../shared/vision.js";

function makeGrid(fill: number): Uint8Array {
  const g = new Uint8Array(VISION_GRID_SIZE);
  g.fill(fill);
  return g;
}

function makeCenteredSubjectGrid(
  bg: number,
  fg: number,
  xMin = 10,
  xMax = 22,
  yMin = 6,
  yMax = 18
): Uint8Array {
  const g = makeGrid(bg);
  for (let y = yMin; y < yMax; y++) {
    for (let x = xMin; x < xMax; x++) {
      g[y * VISION_GRID_WIDTH + x] = fg;
    }
  }
  return g;
}

describe("shared/audio utilities", () => {
  it("computes rms and toDb with -120 dB floor", () => {
    expect(rms([])).toBe(0);
    expect(rms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 5);
    expect(toDb(0)).toBe(DB_FLOOR);
    expect(toDb(-1)).toBe(DB_FLOOR);
    expect(toDb(1)).toBeCloseTo(0, 5);
    expect(toDb(0.1)).toBeCloseTo(-20, 5);
  });

  it("downsamples with box filter and throws on upsampling", () => {
    const input = new Float32Array([0.2, 0.4, 0.6, 0.8, 1.0, 0.0]);
    const out = downsample(input, 48000, 16000);
    expect(out.length).toBe(2);
    expect(out[0]).toBeCloseTo(0.4, 5);
    expect(out[1]).toBeCloseTo(0.6, 5);

    expect(() => downsample(input, 16000, 48000)).toThrow(/upsample/i);
    expect(() => downsample(input, 0, 16000)).toThrow();
  });

  it("converts floats to Int16 with clamping and concatenates chunks", () => {
    const pcm = floatToInt16(new Float32Array([-2, -1, 0, 1, 2]));
    expect(Array.from(pcm)).toEqual([-32768, -32768, 0, 32767, 32767]);

    const joined = concatInt16([new Int16Array([1, 2]), new Int16Array([3, 4, 5])]);
    expect(Array.from(joined)).toEqual([1, 2, 3, 4, 5]);
  });

  it("encodes valid 44-byte RIFF/WAVE headers in encodeWav and pcmBytesToWav", () => {
    const samples = new Int16Array([0, 1000, -1000, 32767]);
    const wav = encodeWav(samples, 16000, 1);
    expect(wav.byteLength).toBe(44 + samples.byteLength);

    const ascii = (start: number, len: number) =>
      String.fromCharCode(...wav.slice(start, start + len));
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

    expect(ascii(0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + samples.byteLength);
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(samples.byteLength);
    expect(view.getInt16(46, true)).toBe(1000);

    const wrapped = pcmBytesToWav(new Uint8Array([1, 2, 3, 4]), 24000, 1, 16);
    expect(wrapped.byteLength).toBe(48);
    expect(new DataView(wrapped.buffer).getUint32(24, true)).toBe(24000);
  });

  it("computes wordsPerMinute returning 0 under 5s and rollingDynamicRangeDb", () => {
    expect(wordsPerMinute(15, 4.9)).toBe(0);
    expect(wordsPerMinute(0, 30)).toBe(0);
    expect(wordsPerMinute(150, 60)).toBe(150);

    expect(rollingDynamicRangeDb([-30])).toBe(0);
    expect(rollingDynamicRangeDb([-28, -28, -28, -28])).toBe(0);
    expect(
      rollingDynamicRangeDb([-40, -38, -32, -26, -20, -18, -15, -12, -10, -8])
    ).toBeGreaterThan(20);
  });
});

describe("shared/audio VoiceActivity (Lesson 4)", () => {
  it("starts with null noiseFloorDb and ignores speech during the first 400ms unless seeded", () => {
    const va = new VoiceActivity();
    expect(va.getNoiseFloorDb()).toBeNull();

    va.update(-55, 0);
    expect(va.getNoiseFloorDb()).toBe(-55);
    const earlyLoud = va.update(-20, 250);
    expect(earlyLoud.speaking).toBe(false);
    expect(va.getFirstSpeechMs()).toBeNull();

    const afterWarmup = va.update(-20, 450);
    expect(afterWarmup.speaking).toBe(true);
    expect(va.getFirstSpeechMs()).toBe(450);
  });

  it("detects speech immediately when floor is seeded via seedFloor()", () => {
    const va = new VoiceActivity();
    va.seedFloor(-55);
    const frame = va.update(-30, 100);
    expect(frame.speaking).toBe(true);
    expect(va.getFirstSpeechMs()).toBe(100);
  });

  it("records pauses >= 1.5s only after firstSpeechMs and closes open pause on finish()", () => {
    const va = new VoiceActivity();
    va.seedFloor(-60);

    // Silence before first speech is never recorded as a pause
    va.update(-60, 0);
    va.update(-60, 3000);
    expect(va.getPauses()).toHaveLength(0);

    // Speak from 3.5s to 4.5s
    va.update(-25, 3500);
    va.update(-25, 4500);

    // Short 1.0s silence (under 1.5s threshold) -> not recorded
    va.update(-60, 4600);
    va.update(-25, 5500);
    expect(va.getPauses()).toHaveLength(0);

    // Deliberate 2.0s pause from 6.0s to 8.0s -> recorded
    va.update(-60, 6000);
    const resume = va.update(-25, 8000);
    expect(resume.closedPause).toMatchObject({
      startSec: 6,
      endSec: 8,
      durationSec: 2,
    });
    expect(va.getPauses()).toHaveLength(1);

    // Open pause at the end closed by finish()
    va.update(-60, 9000);
    const all = va.finish(11000);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ startSec: 9, endSec: 11, durationSec: 2 });
  });
});

describe("shared/vision MotionActivity (Lesson 4B)", () => {
  it("validates grid size and computes 0ms motionEnergy between frames", () => {
    const ma = new MotionActivity();
    expect(() => ma.update(new Uint8Array(10), 0)).toThrow();

    const frameA = makeCenteredSubjectGrid(40, 180);
    const frameB = makeCenteredSubjectGrid(40, 180, 12, 24, 6, 18);

    const r1 = ma.update(frameA, 0);
    expect(r1.motionEnergy).toBe(0);

    const r2 = ma.update(frameB, 250);
    expect(r2.motionEnergy).toBeGreaterThan(0.03);
    expect(r2.motionEnergy).toBeLessThan(0.35);
    expect(r2.offFrame).toBe(false);
  });

  it("tracks frozenStatue duration and resets when speaker moves", () => {
    const ma = new MotionActivity();
    const still = makeCenteredSubjectGrid(50, 170);

    ma.update(still, 0);
    ma.update(still, 1000);
    const frozen = ma.update(still, 3000);
    expect(frozen.frozen).toBe(true);
    expect(frozen.consecutiveFrozenSec).toBeCloseTo(3, 5);

    // Big gesture resets consecutiveFrozenSec
    const moved = makeCenteredSubjectGrid(50, 220, 4, 28, 2, 22);
    const active = ma.update(moved, 3250);
    expect(active.frozen).toBe(false);
    expect(active.consecutiveFrozenSec).toBe(0);
  });

  it("detects offFrame on flat/covered camera and leanIn when center subject expands", () => {
    const ma = new MotionActivity();
    // Establish baseline presence
    const normal = makeCenteredSubjectGrid(80, 130, 11, 21, 7, 17);
    ma.update(normal, 0);
    ma.update(normal, 250);

    // Lean in: larger high-contrast presence in center
    const leaned = makeCenteredSubjectGrid(30, 220, 8, 24, 4, 20);
    const leanRes = ma.update(leaned, 500);
    expect(leanRes.offFrame).toBe(false);
    expect(leanRes.leanIn).toBe(true);

    // Covered camera / blank frame
    const blank = makeGrid(12);
    const offRes = ma.update(blank, 750);
    expect(offRes.offFrame).toBe(true);

    const summary = ma.summarizeWindow(true);
    expect(summary.leanInDetected).toBe(true);
    expect(summary.offFrameDetected).toBe(true);
    expect(summary.peakEnergy).toBeGreaterThan(0);

    // After reset, fresh window starts clean
    const empty = ma.summarizeWindow(false);
    expect(empty.avgEnergy).toBe(0);
    expect(empty.leanInDetected).toBe(false);
    expect(VISION_GRID_HEIGHT).toBe(24);
  });
});
