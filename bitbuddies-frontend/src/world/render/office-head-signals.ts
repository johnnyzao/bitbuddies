import type { IconName, Sprite } from '../../art/api';
import { officeIconSprite, officeProcessCountSprite } from '../../art/office-icons';
import { hourglassIcon } from '../sim/shell';
import type { OfficeActorBubble } from './office-actor-marks';
import { isOfficeQuestion, type BubbleTone } from './office-bubble-policy';
import type { OfficeInk } from './office-callout-layout';
import { opaqueBounds } from './office-scene-index';
import { signalCrosses, signalMotion, signalSlots, signalTail, type SignalBox, type SignalSlot, type SignalTail } from './office-signal-layout';
import { OfficeLabelHits } from './office-overlay-order';
import type { OverlayOccupancy } from './overlay-occupancy';
import type { HeadInfo } from './renderer';
import { workTransferFootprint, workTransferPosition, type WorkTransferPosition } from './work-transfer-marker-layout';

type Glyph = Exclude<IconName, 'coin'>;
type Color = readonly [paper: string, rule: string, text: string];
const day: Record<BubbleTone, Color> = {
  alert: ['#ffdb78', '#b68020', '#2b1706'],
  deliver: ['#e2f0ff', '#5889be', '#102840'],
  shell: ['#1d2433', '#74829b', '#c6f8c2'],
  info: ['#f5fcff', '#3a586a', '#0c1317'],
  say: ['#f5fcff', '#3a586a', '#0c1317'],
};
const night: Record<BubbleTone, Color> = { ...day,
  deliver: ['#273e53', '#7aa7d9', '#eef6ff'],
  info: ['#22323b', '#9eb8c2', '#ffffff'],
  say: ['#22323b', '#9eb8c2', '#ffffff'],
};
interface Frame {
  time: number; zoom: number; width: number; height: number; dark: boolean;
  x(wx: number): number; y(wy: number): number;
}
interface Signal {
  cue: OfficeActorBubble; sprite: Sprite; size: number; x: number; y: number;
  stable: SignalBox; visible: SignalBox; reveal: number; glint: number;
}
interface Caption { slot: SignalSlot; tail: SignalTail; lines: readonly string[] }
interface Choice extends Caption { cost: number }

const intersects = (a: SignalBox, b: SignalBox) => a.x < b.x + b.w + 2 && a.x + a.w + 2 > b.x && a.y < b.y + b.h + 2 && a.y + a.h + 2 > b.y;

function glyph(cue: OfficeActorBubble, elapsed: number): Glyph {
  if (cue.tone === 'alert') return isOfficeQuestion(cue.ch) ? 'question' : 'alert';
  if (cue.tone === 'shell') return hourglassIcon(elapsed) as Glyph;
  if (cue.tone === 'say') return 'chat';
  return cue.tone === 'deliver' ? 'box' : 'idea';
}

function spriteInk(sprite: Sprite, x: number, y: number, size: number): SignalBox {
  const pixels = opaqueBounds(sprite.canvas);
  const sx = size / sprite.canvas.width, sy = size / sprite.canvas.height;
  return { x: x + pixels.x * sx, y: y + pixels.y * sy, w: pixels.w * sx, h: pixels.h * sy };
}

function tailPath(ctx: CanvasRenderingContext2D, slot: SignalSlot, tail: SignalTail) {
  const sx = slot.edge === 'above' ? 3 : 0, sy = slot.edge === 'above' ? 0 : 3;
  const { base, elbow, tip } = tail;
  ctx.beginPath();
  ctx.moveTo(base.x - sx, base.y - sy);
  ctx.lineTo(elbow.x - sx * .55, elbow.y - sy * .55);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(elbow.x + sx * .55, elbow.y + sy * .55);
  ctx.lineTo(base.x + sx, base.y + sy);
  ctx.closePath();
}

/** Above-light, head-anchored icon and attached copy. The previous pointer map survives a failed frame. */
export class OfficeHeadSignals {
  private readonly signals = new Map<OfficeActorBubble, Signal>();
  private readonly captions = new Map<OfficeActorBubble, Caption>();
  private readonly figures: SignalBox[] = [];
  private readonly paths: SignalBox[] = [];
  private shown = new OfficeLabelHits();
  private next = new OfficeLabelHits();
  private frame!: Frame;

  constructor(private readonly ctx: CanvasRenderingContext2D, private readonly ink: OfficeInk,
    private readonly space: OverlayOccupancy, private readonly font: string) {}

  hit(x: number, y: number) { return this.shown.at(x, y); }

  begin(frame: Frame, heads: Iterable<HeadInfo>) {
    this.frame = frame;
    this.signals.clear(); this.captions.clear(); this.next.reset(); this.figures.length = 0; this.paths.length = 0;
    for (const h of heads) if (h.visible) this.figures.push({ x: frame.x(h.bx), y: frame.y(h.by), w: h.bw * frame.zoom, h: h.bh * frame.zoom });
  }

  prepare(cues: readonly OfficeActorBubble[], legacyLift: (cue: OfficeActorBubble) => number) {
    const { frame } = this;
    for (const cue of [...cues].sort((a,b) => b.prio - a.prio || a.head.x - b.head.x)) {
      const cx = frame.x(cue.head.x), top = frame.y(cue.head.y);
      if (cx < 1 || cx > frame.width - 1 || top < 2 || top > frame.height) continue;
      const elapsed = Math.max(0, frame.time - cue.changedAt);
      const motion = signalMotion(elapsed, cue.tone === 'alert');
      const size = frame.zoom >= 1.8 ? 32 : 16;
      const sprite = officeIconSprite(glyph(cue, elapsed), elapsed);
      const idle = officeIconSprite(glyph(cue, 0), 0);
      const x = Math.round(cx - size / 2);
      const base = spriteInk(idle, 0, 0, size);
      const jump = Math.round(motion.lift * (size === 32 ? 8 : 5));
      let y = Math.round(top - 3 - base.y - base.h - legacyLift(cue));
      let stable = spriteInk(idle, x, y, size);
      // Clustered actors keep their exact column, using only small vertical staggering.
      const prior = this.signals.values();
      const occupied = Array.from(prior, signal => signal.stable);
      while (occupied.some(other => intersects(stable, other))) {
        y -= Math.ceil(stable.h + 3); stable = spriteInk(idle, x, y, size);
      }
      const visible = spriteInk(sprite, x, y - jump, size);
      this.space.add(stable.x, Math.min(stable.y, visible.y), stable.w, Math.max(stable.y + stable.h, visible.y + visible.h) - Math.min(stable.y, visible.y));
      this.signals.set(cue, { cue, sprite, size, x, y: y - jump, stable, visible, reveal: motion.reveal, glint: motion.glint });
    }
  }

  prepareTransfers(candidates: ReadonlyMap<string, number>, heads: ReadonlyMap<string, HeadInfo>, view: SignalBox): WorkTransferPosition[] {
    const { frame } = this;
    const positions: WorkTransferPosition[] = [];
    if (!candidates.size) return positions;
    const byAgent = new Map(Array.from(this.signals.values(), signal => [signal.cue.ch.id, signal.stable] as const));
    for (const [id, since] of candidates) {
      const head = heads.get(id);
      if (!head?.visible) continue;
      const mark = workTransferPosition(id, frame.x(head.x), frame.y(head.y), frame.zoom >= 1.8 ? 32 : 24,
        Math.max(0, frame.time - since), view, box => this.space.covers(box.x, box.y, box.w, box.h), byAgent.get(id));
      if (!mark) continue;
      const bounds = workTransferFootprint(mark.x, mark.y, mark.w);
      this.space.add(bounds.x, bounds.y, bounds.w, bounds.h);
      this.paths.push(bounds);
      positions.push(mark);
    }
    return positions;
  }

  reserve(cue: OfficeActorBubble) {
    const mark = this.signals.get(cue);
    if (!mark?.reveal || cue.chip || !cue.text) return false;
    let width = Math.min(this.frame.width < 480 ? 104 : 144, Math.max(46, Math.ceil(this.ink.width(this.font, cue.text) + 17)));
    if (width % 2 === 1) width += 1;
    const lines = this.lines(cue.text, width - 16);
    const height = lines.length > 1 ? 32 : 20;
    const neighbours = [...this.signals.values()].filter(item => item !== mark);
    const nearest = cue.tone === 'alert' ? neighbours.filter(m => m.cue.tone === 'alert')
      .sort((a,b) => Math.abs(a.stable.x - mark.stable.x) - Math.abs(b.stable.x - mark.stable.x))[0] : undefined;
    const outer = nearest && Math.abs(nearest.stable.x - mark.stable.x) < 70 ? (mark.stable.x >= nearest.stable.x ? 1 : -1) : cue.ch.dir === 'left' ? -1 : 1;
    const avoid = [...this.figures, ...neighbours.map(item => item.stable), ...this.paths];
    let winner: Choice | undefined;
    for (const raw of signalSlots(mark.stable, width, height, outer)) {
      const x = Math.round(Math.max(3, Math.min(this.frame.width - width - 3, raw.x))), y = Math.round(raw.y);
      if (y < 3 || y + height > this.frame.height - 3 || this.space.covers(x, y, width, height)
        || this.figures.some(body => intersects({ x, y, w: width, h: height }, body))) continue;
      const slot = { ...raw, x, y };
      const planned = signalTail(slot, mark.stable), tail = signalTail(slot, mark.visible);
      if (!planned || !tail || planned.length > (cue.tone === 'alert' ? 29 : 22) || crossesAny(planned, tail, avoid)) continue;
      const cost = planned.length + raw.bias;
      if (!winner || cost < winner.cost) winner = { slot, tail, lines, cost };
    }
    if (!winner) return false;
    const { slot, tail } = winner;
    const route = { x: Math.min(tail.base.x, tail.tip.x) - 1, y: Math.min(tail.base.y, tail.tip.y) - 1,
      w: Math.abs(tail.base.x - tail.tip.x) + 2, h: Math.abs(tail.base.y - tail.tip.y) + 2 };
    this.space.add(slot.x, slot.y, slot.w, slot.h);
    this.space.add(route.x, route.y, route.w, route.h);
    this.paths.push(slot, route);
    this.captions.set(cue, winner);
    return true;
  }

  private lines(text: string, available: number) {
    const row = text.replace(/\s+/gu, ' ').trim();
    if (this.ink.width(this.font, row) <= available) return [row];
    const words = row.split(' ');
    let split = 1;
    while (split < words.length && this.ink.width(this.font, words.slice(0, split + 1).join(' ')) <= available) split++;
    return [this.ink.span(this.font, words.slice(0, split).join(' '), available), this.ink.span(this.font, words.slice(split).join(' '), available)].filter(Boolean);
  }

  paintCaption(cue: OfficeActorBubble) {
    const placed = this.captions.get(cue), mark = this.signals.get(cue);
    if (!placed || !mark) return;
    const { ctx } = this, { slot: s, tail, lines } = placed;
    const [paper, rule, text] = (this.frame.dark ? night : day)[cue.tone];
    const reveal = mark.reveal;
    ctx.save();
    ctx.globalAlpha = Math.min(1, cue.alpha) * Math.min(1, reveal * 1.5);
    ctx.fillStyle = paper; ctx.strokeStyle = rule; ctx.lineWidth = 1;
    tailPath(ctx, s, tail); ctx.fill(); ctx.stroke();
    const clip = s.edge === 'above' ? { x: s.x - 1, y: s.y + (1 - reveal) * s.h, w: s.w + 2, h: reveal * s.h + 1 }
      : { x: s.edge === 'right' ? s.x - 1 : s.x + (1 - reveal) * s.w, y: s.y - 1, w: reveal * s.w + 1, h: s.h + 2 };
    ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip();
    ctx.beginPath(); ctx.roundRect(s.x + .5, s.y + .5, s.w - 1, s.h - 1, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = text; ctx.font = this.font; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    lines.forEach((value, i) => {
      const tx = Math.round(s.x + (s.w - this.ink.width(this.font, value)) / 2);
      const ty = Math.round(s.y + s.h / 2 + (i - (lines.length - 1) / 2) * 12 + 1);
      ctx.fillText(value, tx, ty);
    });
    ctx.restore();
    if (cue.tone === 'alert' && reveal >= .85) this.next.add(cue.ch.id, s.x, s.y, s.w, s.h);
  }

  commitIcons() {
    const { ctx } = this;
    for (const { cue, sprite, size, x, y, visible, glint } of this.signals.values()) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, cue.alpha * cue.ch.alpha);
      if (glint) ctx.filter = `brightness(${1 + glint})`;
      ctx.drawImage(sprite.canvas, x, y, size, size);
      if (cue.tone === 'shell' && cue.ch.shellCount > 1) {
        const counter = officeProcessCountSprite(cue.ch.shellCount);
        ctx.drawImage(counter.canvas, x + size - 4, y + size - counter.ay);
      }
      ctx.restore();
      if (cue.tone === 'alert') this.next.add(cue.ch.id, visible.x - 2, visible.y - 2, visible.w + 4, visible.h + 4);
    }
    [this.shown, this.next] = [this.next, this.shown];
  }

  hasSpeech(agentId: string) { return [...this.signals.keys()].some(cue => cue.ch.id === agentId && cue.tone === 'say'); }
}

function crossesAny(plan: SignalTail, actual: SignalTail, avoid: readonly SignalBox[]) {
  return signalCrosses(plan, avoid) || signalCrosses(actual, avoid);
}
