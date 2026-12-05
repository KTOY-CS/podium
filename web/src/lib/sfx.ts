type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Pure Web Audio sound effects & ambient room-murmur synthesizer.
 * Every method is a safe no-op when muted or when Web Audio is unavailable.
 */
export class SoundEffects {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;

  private murmurSource: AudioBufferSourceNode | null = null;
  private murmurFilter: BiquadFilterNode | null = null;
  private murmurGain: GainNode | null = null;
  private murmurRunning = false;
  private lastRoomEnergy = 60;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.murmurGain && this.ctx) {
      const now = this.ctx.currentTime;
      const target = muted ? 0 : this.computeMurmurGain(this.lastRoomEnergy);
      try {
        this.murmurGain.gain.setTargetAtTime(target, now, 0.15);
      } catch {
        // Ignore if context is closed
      }
    }
  }

  /** Resumes or lazily initializes AudioContext on a user gesture. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {
        // Ignore autoplay policy rejection
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === "closed") {
        this.ctx = null;
      } else {
        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return this.ctx;
      }
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private getWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private getBrownNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (
      this.brownNoiseBuffer &&
      this.brownNoiseBuffer.sampleRate === ctx.sampleRate
    ) {
      return this.brownNoiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 3);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 3.2;
    }
    // Gentle crossfade at loop boundaries to prevent clicks
    const fadeSamples = Math.min(2048, Math.floor(length * 0.05));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIndex = length - fadeSamples + i;
      data[i] = data[i] * t + data[tailIndex] * (1 - t);
    }
    this.brownNoiseBuffer = buffer;
    return buffer;
  }

  /** Soft card-change click (timing lamp transitions, prompt switches). */
  playCardChange(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;

      // Short crisp woody click
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.045);

      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(0.09, now + 0.006);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);

      // Soft paper/card air transient
      const noise = ctx.createBufferSource();
      noise.buffer = this.getWhiteNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1800, now);
      filter.Q.setValueAtTime(1.8, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.045, now + 0.005);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.05);
    } catch {
      // Safe no-op
    }
  }

  /** Bright metallic desk bell ring when allotted time ends (Red card / Q&A end). */
  playEndBell(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      this.triggerBellStrike(ctx, ctx.currentTime, 1.0);
    } catch {
      // Safe no-op
    }
  }

  /** Urgent double-ring desk bell when entering overtime. */
  playOvertimeBell(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      this.triggerBellStrike(ctx, now, 1.0);
      this.triggerBellStrike(ctx, now + 0.34, 1.05);
    } catch {
      // Safe no-op
    }
  }

  private triggerBellStrike(
    ctx: AudioContext,
    startTime: number,
    scale: number
  ): void {
    const partials = [
      { freq: 1046.5, gain: 0.24 * scale, decay: 1.55 },
      { freq: 2098, gain: 0.13 * scale, decay: 1.15 },
      { freq: 3142, gain: 0.075 * scale, decay: 0.8 },
      { freq: 4220, gain: 0.04 * scale, decay: 0.45 },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.freq, startTime);

      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(p.gain, startTime + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + p.decay);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + p.decay + 0.05);
    }
  }

  /** Warm ascending gold chime when Word of the Day is woven in. */
  playWordOfDayChime(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = [783.99, 987.77, 1174.66]; // G5 -> B5 -> D6
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.075;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);

        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(0.11, start + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);

        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.6);
      });
    } catch {
      // Safe no-op
    }
  }

  /** Dramatic filtered-noise whoosh for incoming mid-speech curveballs. */
  playCurveballWhoosh(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;

      const noise = ctx.createBufferSource();
      noise.buffer = this.getWhiteNoiseBuffer(ctx);

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(2.6, now);
      filter.frequency.setValueAtTime(260, now);
      filter.frequency.exponentialRampToValueAtTime(1900, now + 0.16);
      filter.frequency.exponentialRampToValueAtTime(340, now + 0.44);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.48);

      // Subtle low pitch sweep accent
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(150, now + 0.34);

      oscGain.gain.setValueAtTime(0.0001, now);
      oscGain.gain.linearRampToValueAtTime(0.07, now + 0.06);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.38);
    } catch {
      // Safe no-op
    }
  }

  /** Synthesized layered applause bursts. */
  playApplause(durationSec = 1.4): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const total = clamp(durationSec, 0.5, 4);
      const clapCount = Math.floor(total * 24);
      const buffer = this.getWhiteNoiseBuffer(ctx);

      for (let i = 0; i < clapCount; i++) {
        const progress = i / clapCount;
        const offset = Math.random() * total * 0.92;
        const start = now + offset;
        const envelopeScale =
          progress < 0.2 ? 0.5 + progress * 2.5 : 1 - (progress - 0.2) * 0.75;

        const src = ctx.createBufferSource();
        src.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(950 + Math.random() * 1400, start);
        filter.Q.setValueAtTime(1.4 + Math.random() * 1.4, start);

        const g = ctx.createGain();
        const peak = (0.04 + Math.random() * 0.045) * envelopeScale;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(peak, start + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);

        src.connect(filter);
        filter.connect(g);
        g.connect(ctx.destination);
        src.start(start, Math.random() * 0.6, 0.09);
      }
    } catch {
      // Safe no-op
    }
  }

  /** Subtle chuckle / warm positive audience micro-cue. */
  playPositiveCue(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const pulses = [
        { offset: 0, freq: 440, dur: 0.09 },
        { offset: 0.095, freq: 554.37, dur: 0.14 },
      ];
      for (const pulse of pulses) {
        const start = now + pulse.offset;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(pulse.freq, start);
        osc.frequency.exponentialRampToValueAtTime(
          pulse.freq * 1.04,
          start + pulse.dur
        );

        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(0.065, start + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, start + pulse.dur);

        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + pulse.dur + 0.02);
      }
    } catch {
      // Safe no-op
    }
  }

  /** Alias for subtle chuckle / joke-landed cue. */
  playChuckle(): void {
    this.playPositiveCue();
  }

  private computeMurmurGain(energy: number): number {
    const e = clamp(energy, 0, 100);
    // Quiets above 70, rises smoothly as energy drops below 50
    if (e >= 70) return 0.002;
    if (e <= 50) {
      const restlessness = (50 - e) / 50; // 0 at 50, 1 at 0
      return 0.015 + restlessness * 0.065; // up to 0.08
    }
    // Smooth taper between 50 and 70
    const t = (70 - e) / 20;
    return 0.002 + t * 0.013;
  }

  /** Starts the smooth looping filtered brown-noise room murmur. */
  startMurmur(initialEnergy = 60): void {
    this.lastRoomEnergy = clamp(initialEnergy, 0, 100);
    if (this.murmurRunning) {
      this.setRoomEnergy(this.lastRoomEnergy);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const source = ctx.createBufferSource();
      source.buffer = this.getBrownNoiseBuffer(ctx);
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(290, ctx.currentTime);
      filter.Q.setValueAtTime(0.75, ctx.currentTime);

      const gain = ctx.createGain();
      const target = this.muted
        ? 0
        : this.computeMurmurGain(this.lastRoomEnergy);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.setTargetAtTime(target, ctx.currentTime, 0.35);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start(ctx.currentTime);

      this.murmurSource = source;
      this.murmurFilter = filter;
      this.murmurGain = gain;
      this.murmurRunning = true;
    } catch {
      // Safe no-op
    }
  }

  /** Smoothly adjusts room murmur volume based on room energy (0..100). */
  setRoomEnergy(energy: number): void {
    this.lastRoomEnergy = clamp(energy, 0, 100);
    if (!this.murmurRunning || !this.murmurGain || !this.ctx) return;

    try {
      const target = this.muted
        ? 0
        : this.computeMurmurGain(this.lastRoomEnergy);
      this.murmurGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.35);
    } catch {
      // Safe no-op
    }
  }

  /** Smoothly fades out and stops the room murmur loop. */
  stopMurmur(): void {
    if (!this.murmurRunning) return;
    this.murmurRunning = false;

    const source = this.murmurSource;
    const filter = this.murmurFilter;
    const gain = this.murmurGain;
    this.murmurSource = null;
    this.murmurFilter = null;
    this.murmurGain = null;

    if (!this.ctx || !gain || !source) return;
    try {
      const now = this.ctx.currentTime;
      gain.gain.setTargetAtTime(0.0001, now, 0.08);
      window.setTimeout(() => {
        try {
          source.stop();
          source.disconnect();
          filter?.disconnect();
          gain.disconnect();
        } catch {
          // Already stopped
        }
      }, 280);
    } catch {
      // Safe no-op
    }
  }

  dispose(): void {
    this.stopMurmur();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const sfx = new SoundEffects();
