import { mulberry32 } from '../hash';
import { demoGitHubEvent } from './github';

/** The rehearsal's repository clock never draws from the office or quota streams. */
export class DemoRepositoryClock {
  private readonly draw: () => number;
  private deadline: number;
  private nextPullRequest: number;

  constructor(seed: number, at: number, private readonly speed: number) {
    this.draw = mulberry32((seed ^ 0x6a09e667) >>> 0);
    this.deadline = at + this.interval(10_000, 10_000);
    this.nextPullRequest = 12 + Math.floor(this.draw() * 80);
  }

  private interval(minimum: number, variation: number): number {
    return (minimum + variation * this.draw()) / this.speed;
  }

  cue(at: number): boolean {
    if (at < this.deadline) return false;
    this.deadline = at + this.interval(35_000, 45_000);
    return true;
  }

  actor<T>(available: readonly T[], recovering: readonly T[]): T {
    const preferred = recovering.length > 0 && this.draw() < .6 ? recovering : available;
    return preferred[Math.floor(this.draw() * preferred.length)];
  }

  event(alarm: boolean, branch: string | undefined) {
    const event = demoGitHubEvent(this.draw, { alarm, branch, pr: this.nextPullRequest });
    if (event.kind === 'pr_opened') this.nextPullRequest += 1;
    return event;
  }
}
