export type SignLightLevels = readonly [number, number, number];

export const SIGN_LIGHT_ONSET = 0.07;
const FULL_BRIGHTNESS = 0.38;
const FAULT_DURATION_MS = 1100;

type Key = readonly [time: number, level: number];

// Two cuts in the center, focus on the right loses power on the second cut.
const CENTER: readonly Key[] = [
  [0, 1], [55, 1], [100, 0.22], [182, 0.22], [246, 0.92], [326, 0.92],
  [372, 0.08], [510, 0.08], [586, 0.62], [690, 0.62], [840, 1], [1100, 1],
];
const RIGHT: readonly Key[] = [
  [0, 1], [275, 1], [373, 0.44], [528, 0.44], [674, 0.88], [820, 1], [1100, 1],
];

function ramp(value: number, start: number, end: number): number {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function sample(keys: readonly Key[], ms: number): number {
  for (let i = 1; i < keys.length; i++) {
    const [end, to] = keys[i];
    if (ms > end) continue;
    const [start, from] = keys[i - 1];
    return from + (to - from) * ramp(ms, start, end);
  }
  return 1;
}

/** Local lighting, advanced by the world's clock while the sign is visible. */
export class EntranceSignLights {
  private readonly levels: [number, number, number] = [0, 0, 0];
  private waitMs: number | null = null;
  private faultMs: number | null = null;

  constructor(private readonly random = Math.random) {}

  reset(): void {
    this.waitMs = null;
    this.faultMs = null;
  }

  update(night: number, elapsedMs: number, animate: boolean): SignLightLevels {
    if (!animate || night < FULL_BRIGHTNESS) {
      this.reset();
    } else if (elapsedMs > 0) {
      if (this.faultMs !== null) {
        // Keep readable cuts with little fluidity or accelerated playback.
        this.faultMs += Math.min(elapsedMs, 80);
        if (this.faultMs >= FAULT_DURATION_MS) this.faultMs = null;
      } else {
        this.waitMs ??= 20_000 + this.random() * 25_000;
        this.waitMs -= elapsedMs;
        if (this.waitMs <= 0) {
          this.waitMs = null;
          this.faultMs = 0;
        }
      }
    }

    this.levels[0] = ramp(night, SIGN_LIGHT_ONSET, 0.32);
    this.levels[1] = ramp(night, 0.09, 0.35);
    this.levels[2] = ramp(night, 0.11, FULL_BRIGHTNESS);
    if (this.faultMs !== null) {
      this.levels[1] *= sample(CENTER, this.faultMs);
      this.levels[2] *= sample(RIGHT, this.faultMs);
    }
    return this.levels;
  }
}
