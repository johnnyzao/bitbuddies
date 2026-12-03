import type { Gathering } from '../social/gathering';
import type { Character } from '../sim/character';
import { officeRally } from './office-frame-events';

const steamJets = [{ offset: -1, angle: 0 }, { offset: 0, angle: 2 }, { offset: 1, angle: 4 }];

// Offsets from the actor's feet to the bucket in each approved pose.
const bucketMouth = { down: [-1, -12], up: [-10, -9], left: [-6, -10], right: [4, -10] } as const;

export function emitOfficePopcorn(actor: Pick<Character, 'dir' | 'popcornAt'>, feetX: number, feetY: number, now: number,
  release: (x: number, y: number) => void, draw = Math.random): void {
  if (actor.popcornAt > now) return;
  const quietMs = 450, spreadMs = 1_200;
  actor.popcornAt = now + quietMs + draw() * spreadMs;
  const [dx, dy] = bucketMouth[actor.dir] ?? [-1, -11];
  const x = feetX + dx, y = feetY + dy;
  release(x, y);
  // Sample the second kernel after the emitter has taken its own draws.
  if (draw() < .3) release(x, y);
}

/** Machine steam is three interleaved motes, each rising and fading for one cycle. */
export function paintOfficeSteam(ctx: CanvasRenderingContext2D, x: number, y: number, now: number, seed: number): void {
  const clock = now / 900, start = (seed % 7) / 7;
  const nozzle = x - 1;
  ctx.fillStyle = '#ffffff';
  steamJets.forEach(({ offset, angle }, index) => {
    const raw = clock + index / steamJets.length + start;
    const age = ((raw % 1) + 1) % 1;
    const sway = 1.5 * Math.sin(6 * age + angle);
    ctx.globalAlpha = .75 * (1 - age);
    ctx.fillRect(Math.round(nozzle + sway + offset), Math.round(y - 9 * age), 1, 2);
  });
  ctx.globalAlpha = 1;
}

type Point = { x: number; y: number };
const rallyPaint = [
  { y: 'shadow', fill: 'rgba(30,40,60,0.35)', height: 1 },
  { y: 'ball', fill: '#ffffff', height: 2 },
] as const;

export function paintOfficeRallies(ctx: CanvasRenderingContext2D, activities: Iterable<Gathering>, lookup: (id: string) => Point | undefined, now: number): void {
  for (const activity of activities) {
    if (activity.phase !== 'run' || activity.kind !== 'pingpong') continue;
    const players = activity.members.filter(member => member.role === 'player' && !member.left);
    const first = players.findIndex(member => lookup(member.id) !== undefined);
    if (first < 0 || first + 1 >= players.length) continue;
    const a = lookup(players[first].id), b = lookup(players[players.length - 1].id);
    if (!a || !b) continue;
    const stamp = officeRally(a, b, now - activity.startAt);
    for (const mark of rallyPaint) {
      ctx.fillStyle = mark.fill;
      ctx.fillRect(stamp.x, stamp[mark.y], 2, mark.height);
    }
  }
}
