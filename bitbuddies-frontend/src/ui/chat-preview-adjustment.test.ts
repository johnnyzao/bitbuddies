import { describe, expect, it } from 'vitest';
import { editedStyles, readAdjustment } from './chat-preview-adjustment';

describe('preview adjustments', () => {
  it('only submits changed supported fields and interprets bare sizes as CSS pixels', () => {
    expect(editedStyles({ fontSize: '24', color: '#0a1014', text: '', letterSpacing: '-2', opacity: '1' },
      { fontSize: '16px', color: 'rgb(10, 16, 20)', text: 'Siren', letterSpacing: 'normal' }))
      .toEqual({ fontSize: '24px', text: '', letterSpacing: '-2px' });
  });

  it('uses the correlated reply, ignores unknown fields and keeps only effective changes', () => {
    const data = { bitbuddiesPreviewAdjusted: 5, ok: true, changed: ['text', 'color', 'opacity', 'html'],
      before: { text: 'Siren', color: 'rgb(0, 0, 0)', opacity: '1', html: '<div>' },
      current: { text: 'Rocket\u202e', color: 'rgb(17, 153, 255)', opacity: '1', html: '<div>' } };
    expect(readAdjustment(data, 6)).toBeUndefined();
    expect(readAdjustment({ ...data, ok: false }, 5)).toBe(false);
    expect(readAdjustment(data, 5)).toEqual({ current: { text: 'Rocket ', color: 'rgb(17, 153, 255)', opacity: '1' },
      changes: { text: { before: 'Siren', after: 'Rocket ' }, color: { before: 'rgb(0, 0, 0)', after: 'rgb(17, 153, 255)' } }, applied: true });
  });
});
