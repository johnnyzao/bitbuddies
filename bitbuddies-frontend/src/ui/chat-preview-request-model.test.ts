import { describe, expect, it } from 'vitest';
import { PreviewMarkDrafts, readAnnotation, readAnnotationRoute, selectionRect } from './chat-preview-request-model';

const viewport = { width: 800, height: 600 };

describe('preview change requests', () => {
  it('keeps element and region coordinates relative to the captured viewport', () => {
    expect(selectionRect({ x: 80, y: 70 }, { x: 20, y: 10 })).toEqual({ x: 20, y: 10, width: 60, height: 60 });
    const report = readAnnotation({
      bitbuddiesPreviewAnnotation: 3, route: '/stage?light=day#effects', scroll: { x: 0, y: 60 },
      revision: 'r1', state: 'camera=overview', element: {
        tag: 'button', id: 'siren', role: 'button', label: 'Siren', rect: { x: -40, y: 580, width: 120, height: 30 },
        value: 'do not read', outerHTML: '<button>private</button>',
      },
    }, 3, viewport, true);
    expect(report).toEqual({ route: '/stage?light=day#effects', viewport, scroll: { x: 0, y: 60 },
      revision: 'r1', state: 'camera=overview', area: { x: 0, y: 580, width: 80, height: 20 },
      element: { tag: 'button', id: 'siren', role: 'button', label: 'Siren' },
    });
  });

  it('ignores stale requests, unknown fields, off-origin routes and unsolicited element data', () => {
    for (const route of ['//site.test', '/\\site.test', '/__bitbuddies/enter?t=secret', 'https://site.test', '/bad\nroute']) {
      expect(readAnnotationRoute(route)).toBeUndefined();
    }
    const reply = { bitbuddiesPreviewAnnotation: 2, route: '/', session: 'other', state: 'x'.repeat(800),
      element: { tag: 'button', rect: { x: 10, y: 10, width: 30, height: 30 } }, scroll: { x: 1, y: Infinity } };
    expect(readAnnotation(reply, 3, viewport, true)).toBeUndefined();
    expect(readAnnotation(reply, 2, viewport, false)).toEqual({ route: '/', viewport,
      scroll: undefined, revision: undefined, state: 'x'.repeat(500) });
  });

  it('preserves independent drafts for the same project preview in different sessions', () => {
    const drafts = new PreviewMarkDrafts();
    const entry = { kind: 'view' as const, capturedAt: '2026-12-10', context: { viewport } };
    expect(drafts.add(entry)).toBeUndefined();
    drafts.select('s1', 'preview');
    const first = drafts.add(entry)!;
    first.comment = 'Make the rocket brighter.';
    drafts.add(entry);
    drafts.remove(1);
    expect(drafts.add(entry)?.number).toBe(3);
    drafts.select('s2', 'preview');
    expect(drafts.marks).toHaveLength(0);
    drafts.add(entry);
    drafts.select('s1', 'other');
    expect(drafts.marks).toHaveLength(0);
    drafts.select('s1', 'preview');
    expect(drafts.marks.map(mark => mark.number)).toEqual([2, 3]);
    drafts.clear();
    drafts.select('s2', 'preview');
    expect(drafts.marks).toHaveLength(1);
  });
});
