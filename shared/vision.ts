import type { MotionSummary } from "./schemas.js";

export const VISION_GRID_WIDTH = 32;
export const VISION_GRID_HEIGHT = 24;
export const VISION_GRID_SIZE = VISION_GRID_WIDTH * VISION_GRID_HEIGHT;

export const FROZEN_ENERGY_THRESHOLD = 0.015;
export const EXPRESSIVE_MIN_ENERGY = 0.04;
export const EXPRESSIVE_MAX_ENERGY = 0.22;
export const FRANTIC_ENERGY_THRESHOLD = 0.35;

export interface MotionFrameResult {
  motionEnergy: number;
  frozen: boolean;
  consecutiveFrozenSec: number;
  leanIn: boolean;
  offFrame: boolean;
}

export class MotionActivity {
  private prevFrame: Uint8Array | null = null;
  private lastTimeMs: number | null = null;
  private lastEnergy = 0;

  private consecutiveFrozenSec = 0;
  private baselineCenterContrast: number | null = null;
  private baselineSamples = 0;

  private windowEnergySum = 0;
  private windowEnergyCount = 0;
  private windowPeakEnergy = 0;
  private windowFrozenSec = 0;
  private windowLeanIn = false;
  private windowOffFrame = false;

  update(luma: ArrayLike<number>, timeMs: number): MotionFrameResult {
    if (luma.length !== VISION_GRID_SIZE) {
      throw new Error(
        `Expected ${VISION_GRID_SIZE} luma values (${VISION_GRID_WIDTH}x${VISION_GRID_HEIGHT}), got ${luma.length}`
      );
    }

    const dtSec =
      this.lastTimeMs !== null ? Math.max(0, (timeMs - this.lastTimeMs) / 1000) : 0;
    this.lastTimeMs = timeMs;

    const current = new Uint8Array(VISION_GRID_SIZE);
    let totalSum = 0;
    for (let i = 0; i < VISION_GRID_SIZE; i++) {
      const v = Math.max(0, Math.min(255, Math.round(luma[i])));
      current[i] = v;
      totalSum += v;
    }

    let motionEnergy = 0;
    if (this.prevFrame !== null) {
      let diffSum = 0;
      for (let i = 0; i < VISION_GRID_SIZE; i++) {
        diffSum += Math.abs(current[i] - this.prevFrame[i]);
      }
      motionEnergy = Math.min(1, diffSum / (VISION_GRID_SIZE * 255));
    }
    this.prevFrame = current;
    this.lastEnergy = motionEnergy;

    const frameMean = totalSum / VISION_GRID_SIZE;
    let totalVarSum = 0;
    let centerDevSum = 0;
    let centerCount = 0;
    let outerDevSum = 0;
    let outerCount = 0;

    for (let y = 0; y < VISION_GRID_HEIGHT; y++) {
      const inCenterY = y >= 4 && y < 20;
      for (let x = 0; x < VISION_GRID_WIDTH; x++) {
        const v = current[y * VISION_GRID_WIDTH + x];
        const dev = Math.abs(v - frameMean);
        totalVarSum += (v - frameMean) * (v - frameMean);
        if (inCenterY && x >= 8 && x < 24) {
          centerDevSum += dev;
          centerCount++;
        } else {
          outerDevSum += dev;
          outerCount++;
        }
      }
    }

    const frameStdDev = Math.sqrt(totalVarSum / VISION_GRID_SIZE);
    const centerContrast = centerDevSum / Math.max(1, centerCount);
    const outerContrast = outerDevSum / Math.max(1, outerCount);
    const presenceRatio =
      centerContrast / Math.max(1, centerContrast + outerContrast);

    const offFrame = frameStdDev < 8 || centerContrast < 6;

    if (!offFrame && this.baselineSamples < 4) {
      this.baselineCenterContrast =
        this.baselineCenterContrast === null
          ? centerContrast
          : (this.baselineCenterContrast * this.baselineSamples + centerContrast) /
            (this.baselineSamples + 1);
      this.baselineSamples++;
    }

    const leanIn =
      !offFrame &&
      this.baselineCenterContrast !== null &&
      ((centerContrast > this.baselineCenterContrast * 1.28 &&
        presenceRatio > 0.52) ||
        (presenceRatio > 0.68 && centerContrast > 20));

    const frozen = this.windowEnergyCount > 0 && motionEnergy < FROZEN_ENERGY_THRESHOLD;
    if (motionEnergy < FROZEN_ENERGY_THRESHOLD) {
      this.consecutiveFrozenSec += dtSec;
      this.windowFrozenSec += dtSec;
    } else {
      this.consecutiveFrozenSec = 0;
    }

    this.windowEnergySum += motionEnergy;
    this.windowEnergyCount++;
    if (motionEnergy > this.windowPeakEnergy) {
      this.windowPeakEnergy = motionEnergy;
    }
    if (leanIn) this.windowLeanIn = true;
    if (offFrame) this.windowOffFrame = true;

    return {
      motionEnergy,
      frozen,
      consecutiveFrozenSec: this.consecutiveFrozenSec,
      leanIn,
      offFrame,
    };
  }

  getConsecutiveFrozenSec(): number {
    return this.consecutiveFrozenSec;
  }

  getLastEnergy(): number {
    return this.lastEnergy;
  }

  summarizeWindow(resetWindow = true): MotionSummary {
    const avgEnergy =
      this.windowEnergyCount > 0
        ? Math.min(1, this.windowEnergySum / this.windowEnergyCount)
        : 0;
    const summary: MotionSummary = {
      avgEnergy: Math.round(avgEnergy * 1000) / 1000,
      peakEnergy: Math.round(this.windowPeakEnergy * 1000) / 1000,
      frozenSec: Math.round(this.windowFrozenSec * 100) / 100,
      leanInDetected: this.windowLeanIn,
      offFrameDetected: this.windowOffFrame,
    };

    if (resetWindow) {
      this.windowEnergySum = 0;
      this.windowEnergyCount = 0;
      this.windowPeakEnergy = 0;
      this.windowFrozenSec = 0;
      this.windowLeanIn = false;
      this.windowOffFrame = false;
    }

    return summary;
  }
}
