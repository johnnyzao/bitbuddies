export const ELEVATOR_STAGGER_MS = 520;
const fullTravel = 4;
const travelPerSecond = 9;
const lingerMs = 650;

export class Elevator {
  door = 0;
  nextAppearAt = 0;
  private readonly riders = new Set<string>();
  private closingAllowedAt = 0;

  constructor(readonly index: number, readonly spotId: string) {}

  request(rider: string): void {
    this.riders.add(rider);
  }

  release(rider: string, at: number): void {
    if (!this.riders.delete(rider)) return;
    const deadline = at + lingerMs;
    if (deadline > this.closingAllowedAt) this.closingAllowedAt = deadline;
  }

  get load(): number {
    return this.riders.size;
  }

  get isOpen(): boolean {
    return fullTravel - this.door <= 0.05 + Number.EPSILON;
  }

  get state(): number {
    return Math.round(Math.min(fullTravel, Math.max(0, this.door)));
  }

  update(seconds: number, at: number): void {
    const step = travelPerSecond * seconds;
    const open = this.load !== 0 || at < this.closingAllowedAt;
    this.door = open ? Math.min(this.door + step, fullTravel) : Math.max(this.door - step, 0);
  }

  reserveAppear(at: number): number {
    const firstAvailable = this.nextAppearAt > at ? this.nextAppearAt : at;
    this.nextAppearAt = firstAvailable + ELEVATOR_STAGGER_MS;
    return firstAvailable;
  }

  reset(): void {
    this.riders.clear();
    this.closingAllowedAt = this.nextAppearAt = this.door = 0;
  }
}
