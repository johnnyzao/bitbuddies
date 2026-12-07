import type { HeadInfo } from './renderer';
import type { OfficeParticles } from './office-particles';
import type { Sim } from '../sim/sim';
import { paintCiOwner, paintCiRoom } from './office-room-alarm';
import { fxFade, roomEffectFrame, type RoomEffectFrame } from './office-room-effects';

export { beaconFacing, beaconFrame } from './office-room-alarm';
export { fxFade } from './office-room-effects';
export { drawFxBanner } from './office-room-ribbon';

const CONFETTI_RATE = 42;

interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class RoomFxRenderer {
  private frame: RoomEffectFrame = { alarms: [], parties: [], running: [] };
  private remainder = new Map<string, number>();
  private now = 0;

  capture(sim: Sim, now: number, view: View): void {
    this.now = now;
    this.frame = roomEffectFrame(sim.roomFx.active.values(), sim.rooms, now, view);
  }

  drawFloor(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.fillStyle = '#ff2a36';
    for (const alarm of this.frame.alarms) {
      if (!alarm.rects) continue;
      const { x, y, w, h } = alarm.rects.floor;
      const wave = (1 + Math.sin(alarm.age * 2 * Math.PI / 1100)) / 2;
      ctx.globalAlpha = fxFade(alarm.effect, this.now) * (0.08 + 0.09 * wave);
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }

  emit(particles: Pick<OfficeParticles, 'confettiFall'>, dt: number): void {
    const next = new Map<string, number>();
    for (const { effect, age, rects } of this.frame.parties) {
      const key = effect.roomId;
      const carry = this.remainder.get(key) ?? 0;
      if (!rects) { next.set(key, carry); continue; }
      const rate = CONFETTI_RATE * (age < 1500 ? 1.6 : 1) * Math.min(1, (effect.end - this.now) / 2000);
      const quota = carry + Math.min(0.1, dt) * rate;
      const pieces = Math.floor(quota);
      const { floor, room } = rects;
      for (let i = 0; i < pieces; i++) {
        const y = room.y + 4 + Math.random() * 6;
        particles.confettiFall(floor.x + 2 + Math.random() * (floor.w - 4), y, floor.y + floor.h - 4 - y);
      }
      next.set(key, quota - pieces);
    }
    this.remainder = next;
  }

  drawLights(ctx: CanvasRenderingContext2D, heads: ReadonlyMap<string, HeadInfo>): void {
    for (const { effect, age, rects } of this.frame.running) {
      const fade = fxFade(effect, this.now);
      if (fade <= 0) continue;
      if (rects) paintCiRoom(ctx, rects, age, fade, 'running');
    }
    for (const { effect, age, rects } of this.frame.alarms) {
      const fade = fxFade(effect, this.now);
      if (rects) paintCiRoom(ctx, rects, age, fade);
      const head = effect.agentId && heads.get(effect.agentId);
      if (head && head.visible) paintCiOwner(ctx, head, age, fade);
    }
  }
}
