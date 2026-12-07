import { expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { composerMode, composerTip, isSettled, sendStatusText, timeoutError } from './composer-model';
import { composerKey } from './composer-field';
import { insertDictation, pickMimeType } from './dictation';
import { ago, formatBytes, shortPath, spawnFolders } from './spawn';
import { SpawnProjectChoice } from './spawn-projects';

it('leaves the draft intact for composition and multiline shortcuts, while a plain Enter submits', () => {
  const key = { key: 'Enter', shiftKey: false, altKey: false, isComposing: false, ctrlKey: false, metaKey: false };
  expect(composerKey(key)).toEqual({ action: 'submit', isolate: true });
  for (const alternative of [{ shiftKey: true }, { altKey: true }, { isComposing: true }, { key: 'k' }]) {
    expect(composerKey({ ...key, ...alternative })).toEqual({ action: 'input', isolate: true });
  }
});

it('explains why a channel is unavailable and distinguishes acceptance from delivery', () => {
  const lead = { id: 'scribe', kind: 'main', status: 'working', provider: 'codex', canMessage: true } as AgentInfo;
  const env = { local: true, enabled: true, replaying: false };
  expect(composerMode(lead, env).kind).toBe('ready');
  expect(composerMode(lead, { ...env, enabled: false })).toMatchObject({ kind: 'off', text: expect.stringMatching(/Codex/) });
  expect(composerMode({ ...lead, canMessage: false }, env)).toMatchObject({ kind: 'hint', text: expect.stringMatching(/codex:bridge/) });
  expect(composerMode({ ...lead, provider: 'claude', canMessage: false }, env)).toMatchObject({ kind: 'hint', text: expect.stringMatching(/Reload.*bitbuddies-messages@bitbuddies/) });
  expect(composerTip('codex')).toMatch(/session queue/i);
  expect(timeoutError('codex')).toMatch(/check Codex/i);
  const sending = sendStatusText({ phase: 'sending', at: 700 }, 710);
  const queued = sendStatusText({ phase: 'queued', at: 700 }, 710);
  const sent = sendStatusText({ phase: 'sent', at: 700 }, 710);
  expect(new Set([sending, queued, sent]).size).toBe(3);
  expect([sending, queued, sent].every(Boolean)).toBe(true);
  expect(isSettled('sent')).toBe(false);
  expect(isSettled('rejected')).toBe(true);
  expect(sendStatusText({ phase: 'rejected', error: 'Studio closed', at: 700 }, 710)).toContain('Studio closed');
  expect(sendStatusText({ phase: 'delivered', at: 700 }, 12_699, 'codex')).toMatch(/session queue/i);
  expect(sendStatusText({ phase: 'delivered', at: 700 }, 12_700, 'codex')).toBe('');
});

it('explains how to reconnect an existing Claude background session without assuming the plugin is missing', () => {
  const session = { id: 'scribe', kind: 'main', status: 'idle', provider: 'claude', claudeJobId: '0123abcd' } as AgentInfo;
  const env = { local: true, enabled: true, replaying: false };
  expect(composerMode(session, env)).toMatchObject({ kind: 'hint', text: expect.stringMatching(/hasn't connected.*restart the background session/) });
  expect(composerMode({ ...session, canMessage: true }, env)).toEqual({ kind: 'ready' });
});

it('preserves selected folders when discovery removes them and does not show duplicate options', () => {
  const draft = new SpawnProjectChoice();
  const folder = (path: string) => ({ path, name: path.slice(1), lastAt: 81 });
  draft.refresh(['/stacks', '/map', '/stacks'].map(folder), '/map');
  expect(draft.options.map(({ path }) => path)).toEqual(['/stacks', '/map']);
  expect(draft.path).toBe('/map');
  draft.select('/stacks');
  draft.refresh(['/atlas'].map(folder), '/atlas');
  expect([draft.path, draft.custom]).toEqual(['/stacks', true]);
  expect(spawnFolders(null)).toEqual([]);
});

it('labels folder recency and attachment size while shortening only a home directory', () => {
  expect(['/Users/river/notes', 'D:\\Users\\river\\notes', '/srv/notes'].map(shortPath))
    .toEqual(['~/notes', '~\\notes', '/srv/notes']);
  const now = 300_000_000;
  expect([0, now, now - 7 * 60_000, now - 13 * 3_600_000, now - 2 * 86_400_000].map(t => ago(t, now)))
    .toEqual(['', 'now', '7 min', '13 h', '2 d']);
  expect([404, 9 * 1024, 2.5 * 1024 ** 2].map(formatBytes)).toEqual(['404 B', '9 KB', '2,5 MB']);
});

it('inserts a phrase between words without losing either side and gracefully handles an unavailable codec probe', () => {
  const value = 'AB';
  expect(insertDictation(value, 1, 1, ' field notes ')).toEqual({ value: 'A field notes B', caret: 13 });
  expect(insertDictation(value, 1, 1, '  ')).toEqual({ value, caret: 1 });
  expect(pickMimeType(kind => kind.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
  expect(pickMimeType(() => { throw new Error('recorder not ready'); })).toBeUndefined();
});
