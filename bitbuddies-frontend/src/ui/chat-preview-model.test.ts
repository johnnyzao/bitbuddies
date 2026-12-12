import { describe, expect, it } from 'vitest';
import type { PreviewInfo } from '../../../shared/types';
import { linkPath, previewAddress, previewFace, previewsFor, readPageReport, resolvePreviewUrl } from './chat-preview-model';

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
    const team = { teamId: 'desk', sessionId: 'next', previousLeaderSessions: ['s1'] };
    expect(previewsFor(list, team)).toEqual([own]);
    expect(previewsFor(list, { sessionId: 'next' })).toEqual([]);
  });

  it('show a reload only while the server answers', () => {
    expect(previewFace(preview(), true)).toBe('updating');
    expect(previewFace(preview({ state: 'offline' }), true)).toBe('offline');
    expect(previewFace(preview(), false, 'Invalid syntax')).toBe('compile-error');
    expect(previewFace(preview({ state: 'offline' }), false, 'Invalid syntax')).toBe('offline');
    expect(previewFace(preview(), true, 'Invalid syntax')).toBe('updating');
  });

  it('resolves only registered origins in the conversation, keeping the route, query and fragment', () => {
    const office = new URL('http://127.0.0.1:5847/');
    const own = preview({ session: 's1' });
    const other = preview({ id: 'b', port: 4801, target: 5174, session: 's2' });
    const snapshot = preview({ id: 'c', port: 4802, target: undefined, project: '/shop' });
    const shown = previewsFor([own, other, snapshot], { sessionId: 's1', folder: '/shop' });
    expect(resolvePreviewUrl('  http://localhost:5173/menu?day=1#top  ', shown, office)).toEqual({ id: 'a', route: '/menu?day=1#top' });
    expect(resolvePreviewUrl('127.0.0.1:4802/home?next=http://test.example', shown, office)).toEqual({ id: 'c', route: '/home?next=http://test.example' });
    for (const bad of ['https://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:4801', 'http://localhost:5175',
      'http://user@localhost:5173', 'https://other.example:5173', 'javascript:alert(1)', 'http://localhost:5173//outside.example',
      'http://localhost:5173/\\outside.example', 'http://localhost:5173/' + 'a'.repeat(2000)]) {
      expect(resolvePreviewUrl(bad, shown, office), bad).toBeUndefined();
    }
    expect(resolvePreviewUrl('http://127.0.0.1:4800', [...shown, preview({ id: 'collision', port: 4803, target: 4800 })], office)).toBeUndefined();
    const gateway = preview({ origin: 'https://a.preview.example' });
    expect(resolvePreviewUrl('https://a.preview.example/page', [gateway], new URL('https://office.example'))).toEqual({ id: gateway.id, route: '/page' });
  });

  it('accept only a route of the page itself', () => {
    expect(readPageReport({ bitbuddiesPreview: '/menu?day=1#top', back: true })).toEqual({ route: '/menu?day=1#top', back: true, forward: false });
    for (const bad of [null, 'x', {}, { bitbuddiesPreview: 'https://other.example' }, { bitbuddiesPreview: '//other.example' }, { bitbuddiesPreview: '/' + 'a'.repeat(2000) }]) {
      expect(readPageReport(bad)).toBeUndefined();
    }
  });

  it('takes only a bounded plain-text build diagnostic', () => {
    expect(readPageReport({ bitbuddiesPreview: '/', buildDiagnostic: '\nInvalid <tag>\t' })?.diagnostic).toBe('Invalid <tag>');
    expect(readPageReport({ bitbuddiesPreview: '/', buildDiagnostic: { message: 'Wrong type' } })?.diagnostic).toBeUndefined();
    expect(readPageReport({ bitbuddiesPreview: '/', buildDiagnostic: 'x'.repeat(1000) })?.diagnostic?.length).toBe(360);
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
