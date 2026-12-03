import { drawCoin } from '../../art/coin';

const enum Craft { Kernel, Paper, Drop, Coin, Glint }
const enum Cell { X, Y, Dx, Dy, Life, Age, Spin, Tint, Craft, Size }

const paper = ['#fa596f', '#ffb55e', '#ffe580', '#53d394', '#6faeff', '#bb80f3', '#ee84c3'];
const light = ['#fffdf4', '#fff1aa', '#ffd8ee', '#c4efff'];
const physics = [
  { gravity: 260, drag: 0, speed: Infinity },
  { gravity: 150, drag: 2.2, speed: 38 },
  { gravity: 0, drag: 0, speed: Infinity },
  { gravity: 240, drag: 0, speed: Infinity },
  { gravity: -14, drag: 3, speed: Infinity },
] as const;

/** The local office keeps a compact, interleaved pool. Updating a frame allocates nothing. */
export class OfficeParticles {
  private used = 0;
  private readonly cells: Float32Array;

  constructor(readonly cap = 600, private readonly random: () => number = Math.random) {
    this.cells = new Float32Array(cap * Cell.Size);
  }

  get count(): number { return this.used / Cell.Size; }

  private paintRange(lower: number, upper: number): number {
    return lower + this.random() * (upper - lower);
  }

  private paletteIndex(palette: readonly string[]): number {
    return Math.floor(this.random() * palette.length);
  }

  private release(kind: Craft, x: number, y: number, dx: number, dy: number, life: number, tint = 0): void {
    if (this.used >= this.cells.length) return;
    const slot = this.used;
    this.used += Cell.Size;
    const points = this.cells;
    points[slot + Cell.X] = x;
    points[slot + Cell.Y] = y;
    points[slot + Cell.Dx] = dx;
    points[slot + Cell.Dy] = dy;
    points[slot + Cell.Life] = Math.max(.01, life);
    points[slot + Cell.Age] = 0;
    points[slot + Cell.Spin] = this.random() * Math.PI * 2;
    points[slot + Cell.Tint] = tint;
    points[slot + Cell.Craft] = kind;
  }

  popcorn(x: number, y: number): void {
    const lift = this.paintRange(62, 88);
    this.release(Craft.Kernel, x + this.paintRange(-2, 2), y, this.paintRange(-14, 14), -lift,
      .05 + 2 * lift / physics[Craft.Kernel].gravity);
  }

  confetti(x: number, y: number, count = 42): void {
    for (let index = 0; index < count && this.count < this.cap; index += 1) {
      const angle = this.paintRange(-1.2, 1.2);
      const power = this.paintRange(55, 125);
      this.release(Craft.Paper, x + this.paintRange(-3, 3), y, Math.sin(angle) * power, -Math.cos(angle) * power,
        this.paintRange(1.3, 2.2), this.paletteIndex(paper));
    }
  }

  confettiFall(x: number, y: number, distance: number): void {
    const life = this.paintRange(.85, 1.15) * Math.max(.3, distance / 34);
    this.release(Craft.Paper, x, y, this.paintRange(-12, 12), this.paintRange(8, 24), life, this.paletteIndex(paper));
  }

  rain(x: number, y: number, distance: number): void {
    const speed = 32;
    this.release(Craft.Drop, x, y, 0, speed, Math.max(.05, distance / speed));
  }

  coins(x: number, y: number, targetX: number, targetY: number, count = 7): void {
    for (let index = 0; index < count && this.count < this.cap; index += 1) {
      const duration = .55 + index * .07 + this.paintRange(0, .06);
      const start = x + this.paintRange(-2, 2);
      const driftX = targetX - start + this.paintRange(-3, 3);
      const driftY = targetY - y + this.paintRange(-1, 2);
      const fall = .5 * physics[Craft.Coin].gravity * duration * duration;
      this.release(Craft.Coin, start, y, driftX / duration, (driftY - fall) / duration, duration);
    }
  }

  sparkle(x: number, y: number, count = 9): void {
    const angle = Math.PI * 2 / count;
    for (let index = 0; index < count && this.count < this.cap; index += 1) {
      const sweep = index * angle + this.paintRange(0, .5);
      const radius = this.paintRange(5, 11);
      const cos = Math.cos(sweep);
      this.release(Craft.Glint, x + radius * cos, y - 6 + .8 * radius * Math.sin(sweep), 6 * cos, this.paintRange(-18, -10),
        this.paintRange(.8, 1.4), this.paletteIndex(light));
    }
  }

  clear(): void { this.used = 0; }

  update(seconds: number): void {
    const dt = Math.max(0, Math.min(.1, seconds));
    const pool = this.cells;
    let cursor = 0;
    while (cursor < this.used) {
      const age = Math.fround(pool[cursor + Cell.Age] + dt);
      if (age >= pool[cursor + Cell.Life]) {
        this.used -= Cell.Size;
        if (cursor < this.used) pool.copyWithin(cursor, this.used, this.used + Cell.Size);
        continue;
      }

      const rule = physics[pool[cursor + Cell.Craft]];
      const vertical = Math.min(rule.speed, pool[cursor + Cell.Dy] + rule.gravity * dt);
      pool[cursor + Cell.Age] = age;
      pool[cursor + Cell.Dy] = vertical;
      pool[cursor + Cell.Dx] *= 1 - rule.drag * dt;
      pool[cursor + Cell.X] += pool[cursor + Cell.Dx] * dt;
      pool[cursor + Cell.Y] += pool[cursor + Cell.Dy] * dt;
      cursor += Cell.Size;
    }
  }

  draw(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number, now: number): void {
    if (!this.used) return;
    const pool = this.cells;
    for (let slot = 0; slot < this.used; slot += Cell.Size) {
      const type = pool[slot + Cell.Craft];
      const x = Math.round(pool[slot + Cell.X]);
      const y = Math.round(pool[slot + Cell.Y]);
      const pad = type === Craft.Coin ? 5 : 2;
      if (x + pad < left || x - pad > right || y + pad < top || y - pad > bottom) continue;

      const spin = pool[slot + Cell.Spin];
      const alpha = 1 - pool[slot + Cell.Age] / pool[slot + Cell.Life];
      const ink = pool[slot + Cell.Tint];
      switch (type) {
        case Craft.Kernel:
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#fff6dc';
          ctx.fillRect(x, y, 2, 2);
          ctx.fillStyle = '#f2c75c';
          ctx.fillRect(x + 1, y + 1, 1, 1);
          break;
        case Craft.Paper: {
          const wide = Math.sin(now / 90 + spin) >= 0;
          ctx.globalAlpha = Math.min(1, 3.5 * alpha);
          ctx.fillStyle = paper[ink];
          ctx.fillRect(x, y, wide ? 2 : 1, wide ? 1 : 2);
          break;
        }
        case Craft.Drop:
          ctx.globalAlpha = .9;
          ctx.fillStyle = '#7cc4ff';
          ctx.fillRect(x, y, 1, 2);
          break;
        case Craft.Coin: {
          ctx.globalAlpha = 1;
          const width = 3 + 7 * Math.abs(Math.sin(now / 70 + spin));
          drawCoin(ctx, Math.round(x - width / 2), y - 5, 10, width);
          break;
        }
        case Craft.Glint:
          ctx.globalAlpha = Math.min(1, 2.5 * alpha);
          ctx.fillStyle = light[ink];
          if (Math.sin(now / 90 + spin) >= 0) {
            ctx.fillRect(x - 1, y, 3, 1);
            ctx.fillRect(x, y - 1, 1, 3);
          } else {
            ctx.fillRect(x, y, 1, 1);
          }
          break;
      }
    }
    ctx.globalAlpha = 1;
  }
}
