import { TILE } from '../../art/api';
import type { Character } from '../sim/character';
import { buildAnim, furnitureScale } from './anim';
import type { AreaVis } from './scene';

type Visible = (x: number, y: number, w: number, h: number) => boolean;

/** Admit fixtures with their construction scale, leaving depth tie-breaking to the queue. */
export function* officeFixturesInView(areas: Iterable<AreaVis>, intersects: Visible, now: number) {
  for (const area of areas) {
    const { x, y, w, h } = area.px;
    const bleed = [x - TILE, y - 3 * TILE, w + 2 * TILE, h + 4 * TILE] as const;
    if (!intersects(...bleed)) continue;
    const phase = area.room;
    const animation = phase ? buildAnim(phase.phase, phase.progress(now)) : undefined;
    for (const fixture of area.furniture) {
      const { ax, ay, order } = fixture;
      const scale = animation && animation.mode !== 'none' ? furnitureScale(animation, order) : 1;
      if (scale <= .01 || !intersects(ax - 3 * TILE, ay - 4 * TILE, 6 * TILE, 4 * TILE + 4)) continue;
      yield { area, fixture, scale };
    }
  }
}

type Figure = Pick<Character, 'x' | 'y' | 'inside' | 'alpha' | 'hiddenUntil'>;

/** Off-screen figures keep a projected anchor after their last frame, hidden figures do not. */
export function officeActorFrame(actor: Figure, intersects: Visible, now: number): 'hidden' | 'offscreen' | 'paint' {
  const { inside, alpha, hiddenUntil, x, y } = actor;
  if (inside || alpha <= .01 || hiddenUntil > now) return 'hidden';
  return intersects(x - 24, y - 48, 48, 56) ? 'paint' : 'offscreen';
}
