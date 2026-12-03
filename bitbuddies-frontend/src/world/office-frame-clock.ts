const idleGap = 5_000;

/** Separate frame timing, real time and playback time so hiding the office never stretches a frame. */
export class OfficeFrameClock {
  private lastFrame = 0;
  private pageBecameHidden = 0;
  private officeHidden = 0;
  replayAt = 0;

  sample(stamp: number, at: number, playbackScale: number | undefined) {
    const frameSeconds = this.lastFrame === 0 ? 1 / 60 : Math.max(0, Math.min(0.1, (stamp - this.lastFrame) / 1000));
    this.lastFrame = stamp;
    if (playbackScale === undefined) return { realDt: frameSeconds, dt: frameSeconds, now: at };
    const simulationSeconds = frameSeconds * Math.max(0, playbackScale);
    this.replayAt += simulationSeconds * 1_000;
    return { realDt: frameSeconds, dt: simulationSeconds, now: this.replayAt };
  }

  hidden(at: number): void { this.pageBecameHidden = at; }

  shown(at: number): boolean {
    const recover = this.pageBecameHidden > 0 && at - this.pageBecameHidden > idleGap;
    this.lastFrame = 0;
    this.pageBecameHidden = 0;
    return recover;
  }

  suspend(at: number): void { this.officeHidden = at; }

  resume(at: number): boolean {
    const recover = this.officeHidden > 0 && at - this.officeHidden > idleGap;
    this.lastFrame = this.officeHidden = this.pageBecameHidden = 0;
    return recover;
  }
}
