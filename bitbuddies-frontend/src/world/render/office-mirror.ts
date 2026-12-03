import { TILE, type CharacterFrameRequest, type Rect, type Sprite } from '../../art/api';
import type { SeasonalTheme } from '../api';
import type { Character } from '../sim/character';
import { seasonalCostume } from './seasonal';

type Actor = Pick<Character, 'x' | 'y' | 'inside' | 'alpha' | 'dir' | 'seated'>;
type Mirror = { cx: number; baseY: number };
type Model = Pick<Character, keyof Actor | 'appearance' | 'pose' | 'held' | 'info' | 'animT'>;
type Portrait = (request: CharacterFrameRequest, time: number) => Sprite;

const reach = 5;
const sinkStart = 14;
const sinkEnd = 30;
const col = (x: number) => Math.floor(x / TILE);

/** Reuse the facing actors for every mirror drawn in this frame, in roster order. */
export class OfficeMirrorIndex<T extends Actor> {
  private roster: Iterable<T> | undefined;
  private readonly columns = new Map<number, { actor: T; order: number }[]>();

  begin(roster: Iterable<T>): void {
    this.roster = roster;
    this.columns.clear();
  }

  subject({ cx, baseY }: Mirror): T | undefined {
    this.index();
    let reflection: { actor: T; order: number } | undefined;
    for (let column = col(cx - reach); column <= col(cx + reach); column++) {
      const position = this.columns.get(column);
      if (!position) continue;
      for (const candidate of position) {
        if (reflection && candidate.order >= reflection.order) break;
        const { x, y } = candidate.actor;
        if (x >= cx - reach && x <= cx + reach && y >= baseY + sinkStart && y <= baseY + sinkEnd) {
          reflection = candidate;
          break;
        }
      }
    }
    return reflection?.actor;
  }

  private index(): void {
    if (!this.roster) return;
    let order = 0;
    for (const actor of this.roster) {
      if (actor.dir !== 'up' || actor.seated || actor.inside || actor.alpha < .5) continue;
      const key = col(actor.x);
      let column = this.columns.get(key);
      if (!column) this.columns.set(key, column = []);
      column.push({ actor, order: order++ });
    }
    this.roster = undefined;
  }
}

export function projectOfficeMirror(paper: CanvasRenderingContext2D, glass: Rect, actor: Model,
  season: SeasonalTheme, portrait: Portrait): void {
  const grooming = actor.pose === 'groom';
  let face: Sprite;
  try {
    face = portrait({
      appearance: actor.appearance,
      costume: seasonalCostume(season, actor.info.seed),
      pose: grooming ? 'groom' : 'stand',
      held: grooming ? actor.held : 'none',
      dir: 'down', frame: 0, seated: false,
    }, actor.animT);
  } catch {
    return;
  }
  const { x, y, w, h } = glass;
  const faceX = Math.round(x + w * .5 - face.ax);
  const faceY = Math.round(y - 6);
  paper.save();
  try {
    paper.beginPath();
    paper.rect(x, y, w, h);
    paper.clip();
    paper.globalAlpha = actor.alpha * .8;
    paper.drawImage(face.canvas, faceX, faceY);
    paper.globalAlpha = .28;
    paper.fillStyle = '#cfe6f2';
    paper.fillRect(x, y, w, h);
  } finally {
    paper.restore();
  }
}
