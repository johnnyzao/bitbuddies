import { describe, expect, it } from 'vitest';
import type { Character } from '../sim/character';
import { OfficeActorMarks } from './office-actor-marks';
import { OfficeInk } from './office-callout-layout';
import { OfficeNameplates } from './office-nameplates';
import type { HeadInfo } from './renderer';

const actor = (id: string) => ({
  id, mode: 'idle', info: { id, name: id, kind: 'main' }, seated: false,
}) as Character;

const head = (x: number, y: number, visible = true): HeadInfo => ({
  x, y, feetY: y + 26, visible, bx: x - 8, by: y, bw: 16, bh: 26, depth: 0,
});

const frame = {
  time: 1000, zoom: 2, showNames: true, bubbleMode: 'none' as const,
  selected: null, hovered: null, visitor: null,
  scale: 1, originX: 0, originY: 0, width: 400, height: 300,
};

const plates = () => new OfficeNameplates(new OfficeInk((_, text) => text.length), {
  account: () => undefined, fixture: () => undefined,
});

describe('actor mark frames', () => {
  it('only indexes drawn nameplates and gives the frontmost visible label the pointer', () => {
    const [main, lower, visitor, clipped, unseen] = ['main', 'lower', 'visitor', 'clipped', 'unseen'].map(actor);
    const heads = new Map([
      [main.id, head(0, 40)], [lower.id, head(0, 44)], [visitor.id, head(0, 45)],
      [clipped.id, head(521, 44)], [unseen.id, head(0, 40, false)],
    ]);
    const order: string[] = [];
    const marks = new OfficeActorMarks(plates(), {
      reserveBubble: () => false,
      reservePlate: plate => {
        Object.assign(plate, { x: plate.ch === visitor ? 150 : 5, y: 7, w: 70, h: 15 });
        return true;
      },
      drawBubble: () => {},
      drawPlate: plate => order.push(plate.ch.id),
    });
    marks.render([main, lower, visitor, clipped, unseen], heads, { ...frame, visitor, selected: main.id });
    expect(order).toEqual(['lower', 'visitor', 'main']);
    expect(marks.hit(6, 8)).toBe(main.id);
    expect(marks.hit(74, 8)).toBe(main.id);
    expect(marks.hit(160, 8)).toBeNull();
    marks.render([lower], heads, frame);
    expect(marks.hit(6, 8)).toBe(lower.id);
    expect(marks.hit(74, 8)).toBeNull();
  });

  it('keeps the previous click map until another frame is fully painted', () => {
    const [before, after] = ['before', 'after'].map(actor);
    const heads = new Map([[before.id, head(5, 5)], [after.id, head(5, 5)]]);
    let interruption = false;
    const marks = new OfficeActorMarks(plates(), {
      reserveBubble: () => false,
      reservePlate: plate => {
        Object.assign(plate, { x: 0, y: 0, w: 64, h: 15 });
        return true;
      },
      drawBubble: () => {},
      drawPlate: () => { if (interruption) throw new Error('incomplete frame'); },
    });
    marks.render([before], heads, frame);
    interruption = true;
    expect(() => marks.render([after], heads, frame)).toThrow('incomplete frame');
    expect(marks.hit(16, 8)).toBe(before.id);
    interruption = false;
    marks.render([after], heads, frame);
    expect(marks.hit(16, 8)).toBe(after.id);
    marks.render([], heads, frame);
    expect(marks.hit(16, 8)).toBeNull();
  });

  it('keeps waiting indicators when text balloons are disabled', () => {
    const waiting = actor('waiting');
    waiting.mode = 'wait';
    waiting.info.statusSince = 850;
    const marks = new OfficeActorMarks(plates(), {
      prepareSignals: cues => expect(cues).toMatchObject([{ tone: 'alert', text: '', changedAt: 850 }]),
      reserveBubble: () => false, reservePlate: () => false,
      drawBubble: () => {}, drawPlate: () => {},
    });
    marks.render([waiting], new Map([[waiting.id, head(16, 25)]]), frame);
  });
});
