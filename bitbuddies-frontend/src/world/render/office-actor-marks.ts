import type { WorldOptions } from '../api';
import type { Character } from '../sim/character';
import { OfficeBubbleDetail, officeBubble, officeStatusGlyph, type BubbleContent } from './office-bubble-policy';
import { hitWidth, type OfficeNameplate, type OfficeNameplates } from './office-nameplates';
import { OfficeLabelHits, OfficeOverlayOrder } from './office-overlay-order';
import type { HeadInfo } from './renderer';

export interface OfficeActorBubble extends BubbleContent {
  type: 'bubble';
  ch: Character;
  head: HeadInfo;
  chip: boolean;
}

type Badge = OfficeActorBubble | OfficeNameplate;
type Painter = {
  prepareSignals?(bubbles: readonly OfficeActorBubble[]): void;
  reserveBubble(bubble: OfficeActorBubble): boolean;
  reservePlate(plate: OfficeNameplate): boolean;
  drawBubble(bubble: OfficeActorBubble, time: number): void;
  drawPlate(plate: OfficeNameplate, selectionAge: number): void;
};

type MarkFrame = {
  time: number;
  zoom: number;
  showNames: boolean;
  bubbleMode: WorldOptions['bubbles'];
  selected: string | null;
  hovered: string | null;
  visitor: Character | null;
  scale: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
};

/** Project one actor layer and publish its pointer targets once painting finishes. */
export class OfficeActorMarks {
  private readonly order = new OfficeOverlayOrder<Badge>();
  private readonly detail = new OfficeBubbleDetail();
  private readonly queue: Badge[] = [];
  private readonly bubbles: OfficeActorBubble[] = [];
  private readonly paintedPlates: OfficeNameplate[] = [];
  private displayed = new OfficeLabelHits();
  private scratch = new OfficeLabelHits();
  private selection: string | null = null;
  private selectionStarted = 0;

  constructor(private readonly plates: OfficeNameplates, private readonly painter: Painter) {}

  hit(x: number, y: number): string | null { return this.displayed.at(x, y); }

  render(actors: Iterable<Character>, heads: ReadonlyMap<string, HeadInfo>, frame: MarkFrame): void {
    if (frame.selected !== this.selection) {
      this.selection = frame.selected;
      this.selectionStarted = frame.time;
    }
    this.plates.begin();
    this.scratch.reset();
    try {
      this.collect(actors, heads, frame);
      this.detail.apply(this.queue, frame.zoom);
      this.painter.prepareSignals?.(this.queue.filter((badge): badge is OfficeActorBubble => badge.type === 'bubble'));
      const age = frame.time - this.selectionStarted;
      this.order.paint(this.queue, badge => badge.type === 'label'
        ? this.painter.reservePlate(badge) : this.painter.reserveBubble(badge), badge => {
        if (badge.type === 'bubble') {
          this.painter.drawBubble(badge, frame.time);
        } else {
          this.painter.drawPlate(badge, age);
          if (badge.ch !== frame.visitor) this.paintedPlates.push(badge);
        }
      });
      for (let cursor = this.paintedPlates.length; cursor > 0;) {
        const plate = this.paintedPlates[--cursor];
        this.scratch.add(plate.ch.id, plate.x, plate.y, hitWidth(plate), plate.h);
      }
      const old = this.displayed;
      this.displayed = this.scratch;
      this.scratch = old;
    } finally {
      this.paintedPlates.length = 0;
      this.queue.length = 0;
    }
  }

  private collect(actors: Iterable<Character>, heads: ReadonlyMap<string, HeadInfo>, frame: MarkFrame): void {
    const { width, height, scale, originX, originY, visitor, time, bubbleMode } = frame;
    const view = { left: -120, top: -60, right: width + 120, bottom: height + 80 };
    const phase = { agent: frame.selected, hover: frame.hovered, names: frame.showNames, zoom: frame.zoom };
    let bubbleSlot = 0;
    for (const actor of actors) {
      const head = heads.get(actor.id);
      if (!head?.visible) continue;
      const x = head.x * scale + originX;
      const y = head.y * scale + originY;
      if (x < view.left || x > view.right || y < view.top || y > view.bottom) continue;
      const plate = this.plates.plan(actor, head, actor === visitor, phase);
      const content = officeBubble(actor, bubbleMode, time, actor.id === frame.selected, actor.id === frame.hovered)
        ?? (this.painter.prepareSignals ? officeStatusGlyph(actor, time) : undefined);
      if (content) {
        const badge = this.bubbles[bubbleSlot] ??= {
          type: 'bubble', ch: actor, head, chip: false, ...content,
        };
        bubbleSlot++;
        Object.assign(badge, content);
        badge.ch = actor;
        badge.head = head;
        badge.chip = false;
        this.queue.push(badge);
      }
      if (plate) this.queue.push(plate);
    }
  }
}
