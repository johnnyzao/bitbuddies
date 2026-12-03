import { expect, it } from 'vitest';
import { DemoSimulator } from './demo/simulator';
import { applyChanges, compactSnapshot, diffFrames, frameOf, keyframeOf, parseTimeline, toAccountInfo, toAgentInfo } from './timeline';
import type { AccountInfo, AgentInfo } from './types';

const at = Date.UTC(2026, 10, 4, 17, 8);
const source = () => new DemoSimulator({ seed: 447, sessions: 12 }, at).snapshot(at);

it('preserves replay identity and display metadata without exporting private live fields', () => {
  const office = source();
  const codex = office.agents.find(row => row.provider === 'codex')!;
  const live: AgentInfo = { ...codex, title: 'Editorial note '.repeat(60),
    parts: { hairStyle: 'bob', top: '#654321' },
    activity: { id: 'private-marker', kind: 'edit', at: at + 50, text: 'Editing the agenda', detail: 'private-file-hint', icon: '…' },
    shells: [{ id: 'script-stage', label: 'Stages', background: true, kind: 'shell', startedAt: at, command: 'internal-command' }],
  };
  const old = office.accounts.find(row => row.id === codex.account)!;
  const account: AccountInfo = { ...old, email: 'archivist@example.test', organization: 'private-organization',
    configDir: '/fixture/private-config', usage: { source: 'codex', fetchedAt: at, noQuota: true } };
  const scene = compactSnapshot({ ...office, agents: [live, { ...live, id: 'demo:stage', provider: undefined }], accounts: [account] });
  const key = keyframeOf(scene, at, 60_000);
  const bytes = JSON.stringify(key);
  for (const secret of ['private-file-hint', 'internal-command', 'archivist@example.test', 'private-organization', '/fixture/private-config']) {
    expect(bytes).not.toContain(secret);
  }
  const read = parseTimeline(bytes)[0];
  expect(read.t).toBe('k');
  if (read.t !== 'k') throw new Error('Expected the archive to open with a keyframe');
  const stored = read.agents.find(row => row.id === live.id)!;
  expect(stored.title!.length).toBeLessThanOrEqual(160);
  expect(stored).not.toHaveProperty('stats');
  expect(stored).not.toHaveProperty('tasks');
  expect(stored).not.toHaveProperty('recent');
  const replay = toAgentInfo(stored);
  expect(replay).toMatchObject({ provider: 'codex', sessionId: live.id, parts: live.parts, lastEventAt: at + 50,
    tasks: [], stats: { toolCalls: 0 } });
  expect(replay.recent).toEqual([replay.activity]);
  expect(replay.activity?.id).not.toBe(live.activity?.id);
  expect(toAccountInfo(read.accounts[0], at + 170)).toMatchObject({
    configDir: '', provider: 'codex', usage: { source: 'codex', fetchedAt: at + 170, noQuota: true },
  });
  expect(read.agents.find(row => row.id === 'demo:stage')).toMatchObject({ demo: true });
});

it('emits no delta for edits that cannot change playback and does not mutate prior projections', () => {
  const office = source();
  const lead = { ...office.agents[0], waitingFor: 'review the agenda', status: 'waiting' as const,
    parts: { hairStyle: 'bob' as const, top: '#9ab123' } };
  const before = compactSnapshot({ ...office, agents: [lead] });
  const unchanged = compactSnapshot({ ...office, agents: [{ ...lead, lastEventAt: at + 5_000,
    stats: { ...lead.stats, toolCalls: 900 }, parts: { top: '#9ab123', hairStyle: 'bob' } }] });
  expect(diffFrames(before, unchanged)).toBeNull();
  const account = office.accounts[0];
  const after = compactSnapshot({ ...office, accounts: [{ ...account, name: 'Evening Studio' }, ...office.accounts.slice(1)],
    agents: [{ ...lead, status: 'idle', waitingFor: undefined }] });
  const change = diffFrames(before, after)!;
  expect(change.agents).toEqual([[lead.id, { status: 'idle', waitingFor: null }]]);
  const decoded = frameOf(keyframeOf(before, at, 45_000));
  const previous = decoded.agents.get(lead.id)!;
  applyChanges(decoded, JSON.parse(JSON.stringify(change)));
  expect(decoded).toEqual(after);
  expect(previous.waitingFor).toBe('review the agenda');
  expect(previous.status).toBe('waiting');
});
