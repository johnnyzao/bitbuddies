import { describe, expect, it } from 'vitest';
import type { PreviewInfo } from '../../../shared/types';
import { linkPath, previewAddress, previewFace, previewsFor, readPageReport } from './chat-preview-model';

const preview = (patch: Partial<PreviewInfo> = {}): PreviewInfo =>
  ({ id: 'a', port: 4800, target: 5173, label: 'Vite', created: 1, state: 'ready', ...patch });

describe('chat previews', () => {
  it('belong to the session that registered them, or to the project when none did', () => {
    const own = preview({ id: 'own', session: 's1' });
    const other = preview({ id: 'other', session: 's2', project: 'C:\\work\\shop' });
    const loose = preview({ id: 'loose', project: 'C:\\Work\\Shop\\' });
    const list = [own, other, loose];
    expect(previewsFor(list, { sessionId: 's1', folder: 'C:/work/shop' })).toEqual([own, loose]);
    expect(previewsFor(list, { sessionId: 's1' })).toEqual([own]);
    expect(previewsFor(list, undefined)).toEqual([]);
  });

  it('show a reload only while the server answers', () => {
    expect(previewFace(preview(), true)).toBe('updating');
    expect(previewFace(preview({ state: 'offline' }), true)).toBe('offline');
  });

  it('accept only a route of the page itself', () => {
    expect(readPageReport({ bitbuddiesPreview: '/menu?day=1#top', back: true })).toEqual({ route: '/menu?day=1#top', back: true, forward: false });
    for (const bad of [null, 'x', {}, { bitbuddiesPreview: 'https://other.example' }, { bitbuddiesPreview: '//other.example' }, { bitbuddiesPreview: '/' + 'a'.repeat(2000) }]) {
      expect(readPageReport(bad)).toBeUndefined();
    }
  });

  it('turn a route into a link path the office accepts', () => {
    expect(linkPath('/menu?day=1#top')).toBe('/menu?day=1');
    expect(linkPath('/pão do dia')).toBe('/p%C3%A3o%20do%20dia');
    expect(linkPath('//other.example/x')).toBe('/');
    expect(linkPath('/\\other.example/x')).toBe('/');
  });

  it('name the address the person can use', () => {
    expect(previewAddress(preview(), true, 'office.local')).toBe('localhost:5173');
    expect(previewAddress(preview(), false, 'office.local')).toBe('office.local:4800');
    expect(previewAddress(preview({ target: undefined, revision: 1 }), true, 'localhost')).toBe('localhost:4800');
  });
});
