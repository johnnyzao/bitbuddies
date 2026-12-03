import { describe, expect, it, vi } from 'vitest';
import { OfficeRoomCaptions, sizeRoomCaption } from './office-room-captions';

const width = (font: string, value: string) => Number(font.split('px')[0]) * value.length / 2;
const span = (font: string, value: string, available: number) => {
  if (width(font,value) <= available) return value;
  const capacity = Math.floor(available / width(font,'M'));
  return capacity > 0 ? value.slice(0,capacity-1) + '…' : '';
};
const fonts = {
  room: '14px px',
  core: '12px px',
  smallCore: '10px px',
  counter: '12px px',
  sign: (size: number) => `${size}px px`,
};
const marked = { color:'#89abca', provider:'codex' };

function sample() {
  const brush = {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), fillText: vi.fn(),
    arc: vi.fn(), stroke: vi.fn(), textAlign: 'left', globalAlpha: 1, font:'', strokeStyle: '', lineWidth: 0,
  };
  const marker = vi.fn(), reserve = vi.fn();
  const ui = new OfficeRoomCaptions(brush as unknown as CanvasRenderingContext2D,{width,span},fonts,
    id => id==='account' ? marked : undefined,marker,reserve);
  return { ui,brush,marker,reserve };
}

describe('office room captions', () => {
  it('keeps the name ahead of decorations when the column narrows', () => {
    const narrow = sizeRoomCaption({width,span},fonts,'New project',66,[marked,marked],12);
    expect(narrow.title).toBe('New p…');
    expect(narrow.lights).toEqual([]);
    expect(narrow.counter).toBe('');
    expect(narrow.width).toBeLessThanOrEqual(66);
  });

  it('does not abbreviate a naturally short name', () => {
    const view = sizeRoomCaption({width,span},fonts,'UI',60,[marked],0);
    expect(view.title).toBe('UI');
    expect(view.lights).toEqual([marked]);
    expect(view.abbreviated).toBe(false);
  });

  it('projects the capsule at its final position and paints just valid accounts', () => {
    const {ui,brush,marker,reserve}=sample();
    ui.room('UI',100,125,120,['missing','account'],2,'#83a3b8',false);
    expect(marker.mock.calls).toEqual([[104,110,3.5,marked]]);
    expect(brush.globalAlpha).toBe(.8);
    expect(brush.stroke).not.toHaveBeenCalled();
    expect(reserve).toHaveBeenCalledWith(69,99,62,22);
    expect(brush.restore).toHaveBeenCalledOnce();
  });

  it('applies BitBuddies Ice border and high-legibility alpha when sticky', () => {
    const { ui, brush } = sample();
    ui.room('Projects', 100, 34, 140, ['account'], 1, '#4d9465', true, true);
    expect(brush.globalAlpha).toBe(.96);
    expect(brush.strokeStyle).toBe('rgba(169,233,233,.55)');
    expect(brush.lineWidth).toBe(1);
    expect(brush.stroke).toHaveBeenCalledOnce();

    const dimmed = sample();
    dimmed.ui.room('Projects', 100, 34, 140, [], 0, '#4d9465', false, true);
    expect(dimmed.brush.globalAlpha).toBe(.86);
    expect(dimmed.brush.stroke).toHaveBeenCalledOnce();
  });

  it('fits a wall sign from available space, paints both strokes, and restores text alignment', () => {
    const {ui,brush,marker}=sample();
    ui.sign('Buddies',0,10,53,35,false,['missing','account']);
    expect(brush.font).toBe('14px px');
    expect(brush.fillText.mock.calls).toEqual([['Buddies',27,29.5],['Buddies',27,28.5]]);
    expect(brush.textAlign).toBe('left');
    expect(marker).toHaveBeenCalledWith(60,27.5,4,marked);
  });
});
