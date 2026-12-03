import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { MESSAGE_MAX } from '../../../shared/messages';
import type { RoomInfo } from '../../../shared/types';
import { bitbuddiesAppearance } from '../art/character/cast';
import { canEditCharacter, changedParts, EDITOR_GROUPS, rowVisible } from './character-model';
import { canSend, composerMode, messageText, pollDelay, sendStatusText } from './composer-model';
import { arrivals, fileUrl, parseDeliveries, projectName, unseenCount, workLine } from './delivery-feed';
import { insertDictation, pickMimeType } from './dictation';
import { shortPath, SpawnProjectChoice, spawnFolders } from './spawn-projects';

const timestamp = Date.UTC(2026, 8, 24, 16, 23);
const specimen = () => new DemoSimulator({ seed: 414, sessions: 5 }, timestamp).snapshot(timestamp);

it('keeps sending and editing unavailable for history, subagents or a remote client', () => {
  const live = specimen().agents.find(agent => agent.kind === 'main')!;
  const agent = { ...live, id: 'testing:agent', status: 'working' as const, canMessage: true };
  const composer = { enabled: true, local: true, replaying: false };
  const editor = { live: true, terminal: true, local: true, replaying: false, mock: false };
  expect(composerMode(agent, composer).kind).toBe('ready');
  expect(canEditCharacter(agent, editor)).toBe(true);
  expect(composerMode({ ...agent, provider: 'codex', canMessage: false }, composer).kind).toBe('hint');
  expect(composerMode({ ...agent, canMessage: false }, composer).kind).toBe('hint');
  for (const patch of [{ local: false }, { replaying: true }]) {
    expect(composerMode(agent, { ...composer, ...patch }).kind).toBe('off');
    expect(canEditCharacter(agent, { ...editor, ...patch })).toBe(false);
  }
  expect(composerMode({ ...agent, kind: 'sub' }, composer).kind).toBe('off');
  expect(composerMode({ ...agent, status: 'done' }, composer).kind).toBe('off');
  expect(canEditCharacter({ ...agent, kind: 'sub' }, editor)).toBe(false);
  expect(canEditCharacter({ ...agent, id: 'demo:abc' }, editor)).toBe(false);
});

it('keeps the original multiline draft and gives delivery adequate time before polling again', () => {
  const original = '  line 1\nline 2';
  expect(messageText(original + '   \n')).toBe(original);
  expect(canSend(' \n ')).toBe(false);
  expect(canSend('x'.repeat(MESSAGE_MAX))).toBe(true);
  expect(canSend('x'.repeat(MESSAGE_MAX + 1))).toBe(false);
  expect([0, 9_999, 10_000, 39_999, 40_000].map(pollDelay)).toEqual([700, 700, 1500, 1500, 3000]);
  expect(sendStatusText({ phase: 'queued', at: 5 }, 6, 'codex')).toContain('Codex');
  expect(sendStatusText({ phase: 'delivered', at: 5 }, 13_005)).toBe('');
  expect(sendStatusText({ phase: 'failed', at: 5, error: 'Fixture declined' }, 99_000)).toContain('Fixture declined');
});

it('sends only modified appearance values and exposes accessory color only for a worn accessory', () => {
  const appearance = bitbuddiesAppearance(215);
  const next = { ...appearance, hair: '#611172', top: '#c0d0e0', accessory: 'glasses' as const };
  const expected = Object.fromEntries(Object.entries({ hair: next.hair, top: next.top, accessory: next.accessory })
    .filter(([key, value]) => appearance[key as 'hair' | 'top' | 'accessory'] !== value));
  expect(changedParts(appearance, appearance)).toEqual({});
  expect(changedParts(appearance, next)).toEqual(expected);
  const rows = EDITOR_GROUPS.flatMap(group => group.rows);
  expect(rows.map(row => row.key).length).toBe(new Set(rows.map(row => row.key)).size);
  const tint = rows.find(row => row.key === 'accessoryColor')!;
  expect(rowVisible(tint, { accessory: 'none' })).toBe(false);
  expect(rowVisible(tint, next)).toBe(true);
});

it('accepts opaque file ids and supported kinds without mixing old deliveries into arrivals', () => {
  const file = { id: 'a035e4d7', name: 'plan.pdf', kind: 'pdf' };
  const shape = { startedAt: 2_000, finishedAt: 63_000, headline: 'Build plan', text: 'Ready to review', tools: 1, edited: 1,
    attachments: [file, { ...file, id: 'bad-id' }, { ...file, id: 'b793fac9', kind: 'unknown' }],
  };
  const deliveries = parseDeliveries({ deliveries: [{ id: 'today', ...shape }, { id: 'yesterday', ...shape, finishedAt: 6_000 },
    { id: 8, ...shape }, { id: 'no-files', ...shape, attachments: null }] });
  expect(deliveries.map(row => [row.id, row.attachments.length])).toEqual([['today', 1], ['yesterday', 1]]);
  expect(fileUrl(deliveries[0].attachments[0])).toBe('/api/deliveries/file/a035e4d7');
  expect(projectName('C:\\Fixture\\blueprint\\')).toBe('blueprint');
  expect(workLine(deliveries[0])).toContain('1 min');
  expect(arrivals(deliveries, 0)).toEqual([]);
  expect(arrivals(deliveries, 6_000).map(row => row.id)).toEqual(['today']);
  expect(unseenCount(deliveries, 6_000)).toBe(1);
});

it('selects by recent project activity without trampling a path already edited by hand', () => {
  const source = specimen();
  const raw = source.rooms[0];
  const room = (id: string, path: string): RoomInfo => ({ ...raw, id, path });
  const folders = spawnFolders({
    rooms: [room('a', '/root/A'), room('b', 'C:\\Fixture\\B'), room('c', 'relative'), room('demo:suite', '/fixtures'), room('b2', 'C:\\Fixture\\B')],
    agents: [{ ...source.agents[0], roomId: 'b2', lastEventAt: timestamp }],
  });
  expect(folders).toEqual(['C:\\Fixture\\B', '/root/A']);
  const chooser = new SpawnProjectChoice();
  chooser.refresh(folders.map(path => ({ path, name: path, lastAt: timestamp })), '/root/A');
  expect(chooser.path).toBe('/root/A');
  chooser.enterPath('  /fixture/manual  ');
  chooser.refresh([], '');
  expect(chooser.path).toBe('/fixture/manual');
  expect(chooser.custom).toBe(true);
  expect(shortPath('/home/tester/blueprint')).toBe('~/blueprint');
});

it('places dictated text at the selected range and uses a format accepted by the recording browser', () => {
  const result = insertDictation('Check placeholder next', 6, 17, 'the report');
  expect(result.value).toBe('Check the report next');
  expect(result.caret).toBe('Check the report'.length);
  expect(pickMimeType(type => type === 'audio/mp4')).toBe('audio/mp4');
  expect(pickMimeType(type => type === 'audio/webm')).toBe('audio/webm');
  expect(pickMimeType(() => false)).toBeUndefined();
});
