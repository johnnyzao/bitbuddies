export interface OfficeCar { x: number; startX: number; y: number; dir: 1 | -1; speed: number; variant: number }
type Lane = Pick<OfficeCar, 'y' | 'dir'>;
type Point = { x: number; y: number };
type Head = Point & { visible: boolean };
type VisualEvent = { kind: 'confetti' | 'sparkle'; charId: string; at: number }
  | { kind: 'coins'; charId: string; toId: string; at: number };
type Particles = { confetti(x: number, y: number): void; sparkle(x: number, y: number): void; coins(x: number, y: number, endX: number, endY: number): void };

/** Local traffic uses a single application clock and a stable array shared with the lighting pass. */
export class OfficeTraffic {
  private clock = 0;
  private departure?: number;

  constructor(private readonly cars: OfficeCar[], private readonly random: () => number = Math.random) {}

  advance(dt: number, start: number, end: number, interiorWidth: number, lanes: readonly Lane[], variants: number): void {
    if (!lanes.length || !variants) return;
    if (this.departure === undefined) {
      this.departure = 4000;
      for (let model = 0; model < variants; model++) {
        this.add(interiorWidth * (model + .5) / variants, lanes[model % lanes.length], model, 40 + model * 5);
      }
    }
    if (!(dt > 0)) return;
    const timeStep = Math.min(dt, .1);
    this.clock += timeStep * 1000;
    if (this.clock >= this.departure) {
      this.departure = this.clock + 4000 + this.random() * 9000;
      const lane = lanes[Math.floor(this.random() * lanes.length)];
      const speed = 38 + this.random() * 30;
      this.add(lane.dir === 1 ? start : end, lane, Math.floor(this.random() * variants), speed);
    }
    let remaining = 0;
    for (const car of this.cars) {
      car.x += car.dir * car.speed * timeStep;
      if (car.x >= start - 10 && car.x <= end + 10) this.cars[remaining++] = car;
    }
    this.cars.length = remaining;
  }

  private add(x: number, lane: Lane, variant: number, speed: number): void {
    this.cars.push({ x, startX: x, y: lane.y, dir: lane.dir, variant, speed });
  }
}

/** The frame only owns the events queued at entry. Later additions belong to the next frame. */
export function publishOfficeEffects(events: VisualEvent[], heads: ReadonlyMap<string, Head>, painter: Particles, at: number): void {
  if (!events.length) return;
  const pending = events.splice(0, events.length);
  for (const event of pending) {
    const source = heads.get(event.charId);
    if (!source?.visible || event.at < at - 1500) continue;
    switch (event.kind) {
      case 'confetti': painter.confetti(source.x, source.y - 4); break;
      case 'sparkle': painter.sparkle(source.x, source.y + 4); break;
      case 'coins': {
        const receiver = heads.get(event.toId);
        if (receiver?.visible) painter.coins(source.x, source.y + 2, receiver.x, receiver.y + 2);
        break;
      }
    }
  }
}

/** Local ball travel stays on the pixel grid, with its shadow anchored to the table. */
export function officeRally(first: Point, second: Point, elapsed: number) {
  const left = first.x < second.x ? first : second;
  const right = left === first ? second : first;
  const segment = (elapsed % 2200) / 1100;
  const travel = segment > 1 ? 2 - segment : segment;
  const x = Math.round(left.x + 9 + (right.x - left.x - 18) * travel) - 1;
  const deck = (left.y + right.y) / 2 - 9;
  const lift = Math.sin(Math.PI * ((travel * 2) % 1)) * 6;
  return { x, ball: Math.round(deck - lift) - 1, shadow: Math.round(deck) + 1 };
}
