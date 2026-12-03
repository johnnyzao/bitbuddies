import { describe, expect, it, vi } from 'vitest';
import { chooseNameplate, OfficeInk, placeOfficeCallout } from './office-callout-layout';

const face = {
  fonts: { voice: 'voice', caption: 'caption' },
  width: { voice: 170, notice: 220, alert: 340 },
  height: { voice: 17, chip: 20 },
};
const request = { tone: 'info', text: 'Moving to this room', icon: '!', small: false, headX: 45, headY: 72, lift: 11, span: 214 } as const;
const ink = new OfficeInk((_, text) => [...text].length * 7);

describe('office callout fitting', () => {
  it('reserves the original notice or its chip but always retains an alert', () => {
    const regular = placeOfficeCallout(request, face, ink, () => true)!;
    expect(regular).toEqual({ x:4, y:35, w:158, h:20, compact:false, raised:false, text:request.text });
    const smaller = placeOfficeCallout(request, face, ink, (_x,_y,w) => w < 30)!;
    expect(smaller).toMatchObject({ w:21, compact:true, text:'' });
    expect(placeOfficeCallout(request, face, ink, () => false)).toBeUndefined();
    const critical = { ...request, tone:'alert' as const };
    expect(placeOfficeCallout(critical, face, ink, (_x,y) => y < 28)).toMatchObject({ raised:true, y:9 });
    expect(placeOfficeCallout(critical, face, ink, () => false)).toMatchObject({ raised:false, y:35 });
  });

  it('prefers the designated side of an actor and protects an actionable name', () => {
    const preferred = { x:70, y:23, w:78, h:15 };
    expect(chooseNameplate(preferred, 92, false, () => true)).toBe(preferred);
    expect(chooseNameplate(preferred, 92, false, (_x,y) => y > 50)).toEqual({ ...preferred, y:92 });
    expect(chooseNameplate(preferred, 92, false, () => false)).toBeUndefined();
    expect(chooseNameplate(preferred, 92, true, () => false)).toBe(preferred);
  });

  it('never leaves half an emoji or accent and invalidates metrics on font load', () => {
    const measure = vi.fn((_font: string, value: string) => [...value].length);
    const font = new OfficeInk(measure);
    expect(font.span('caption', 'a👩🏿‍💻bcd', 4)).toBe('a…');
    expect(font.span('caption', 'ábcd', 2)).toBe('');
    expect(font.span('caption', 'ábcd', 3)).toBe('á…');
    const before = measure.mock.calls.length;
    expect(font.span('caption', 'ábcd', 3)).toBe('á…');
    expect(measure).toHaveBeenCalledTimes(before);
    font.reset();
    font.span('caption', 'ábcd', 3);
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });
});
