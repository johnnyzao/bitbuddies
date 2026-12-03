
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { DemoSimulator, type DemoOptions } from './simulator';
import { tr } from '../i18n';

it('publishes the BitBuddies material profiles without readdressing either provider', () => {
  const opening = 1_800_000_000_000;
  const local = new DemoSimulator({ seed: 3 }, opening).snapshot(opening);
  const mixed = new DemoSimulator({ seed: 3, idPrefix: 'demo:' }, opening).snapshot(opening);
  const take = ({ accounts }: typeof local) => accounts.map(({ id, short, name, color, provider }) => [id, short, name, color, provider]);
  expect(take(local)).toEqual([
    ['.claude', 'C', 'Lioz', '#f2fbff', undefined],
    ['.claude-conta2', 'D', 'Pinho', '#bd792b', undefined],
    ['.codex', 'X', 'Ard\u00f3sia', '#687eaa', 'codex'],
  ]);
  expect(take(mixed)).toEqual([
    ['demo:.claude', 'X', 'BitBuddies \u00b7 Lioz', '#f2fbff', undefined],
    ['demo:.claude-conta2', 'Y', 'BitBuddies \u00b7 Pinho', '#bd792b', undefined],
    ['demo:.codex', 'Z', 'BitBuddies \u00b7 Ard\u00f3sia', '#687eaa', 'codex'],
  ]);
  expect(local.accounts.every(a => a.email === undefined && a.organization === undefined)).toBe(true);
  expect(mixed.accounts.every(a => a.configDir === tr("(demo)"))).toBe(true);
});

it('ages the Codex quota reading by its own clock even with no open session', () => {
  const opening = 1_800_000_000_000;
  const demo = new DemoSimulator({ seed: 3, sessions: 0 }, opening);
  const codexAt = (at: number) => demo.snapshot(at).accounts.find(account => account.id === '.codex');
  const first = codexAt(opening);
  const stale = codexAt(opening + 31 * 60_000);
  expect(first).toMatchObject({ provider: 'codex', usageStatus: 'ok', usage: { source: 'codex' } });
  expect(stale).toMatchObject({ provider: 'codex', usageStatus: 'stale', usage: first?.usage });
});

// The R27 projection deliberately excludes profile paint and localized display text.
// The digest covers the opening, publication sequence, project lifecycle, work, quota and room effects.
function ledgerDigest(options: DemoOptions): string {
  const start = 1_800_000_000_000;
  const sim = new DemoSimulator(options, start);
  const digest = createHash('sha256');
  const record = (at: number) => {
    const { agents, rooms, accounts, rev } = sim.snapshot(at);
    digest.update(JSON.stringify([at, rev, agents.map(a => [a.id, a.sessionId, a.roomId, a.account, a.status, a.seed, a.appearanceSeed,
      a.activity?.id, a.activity?.tool, a.activity?.kind,
      a.shells?.map(job => [job.id, job.startedAt, job.background, job.kind, job.command]), a.permission?.id]),
    rooms.map(room => [room.id, room.path, room.slot, room.seed, room.createdAt, room.effect?.kind, room.effect?.at, room.effect?.until, room.effect?.agentId]),
    accounts.map(a => [a.id, a.sessions, a.usage])]));
  };
  record(start);
  for (let at = start + 500; at <= start + 190_000; at += 500) {
    const { changed, feed, notices } = sim.tick(at);
    if (!changed) continue;
    digest.update(JSON.stringify([feed.map(f => [f.id, f.agentId, f.activity.kind, f.activity.tool, f.activity.at]),
      notices.map(n => [n.id, n.agentId, n.roomId, n.at, n.level])]));
    record(at);
  }
  return digest.digest('hex');
}

it.each([
  [{ seed: 3 }, 'ad70603c0e72533d12ec3d2e81abf033c7251dc9203babc0447f7590f63ffc51'],
  [{ seed: 101, sessions: 7, idPrefix: 'demo:', speed: 5 }, 'f3cb20ff42363c32cf04e44422049b8ceb074ac067c19e53f211d04ae5a0ccea'],
  [{ seed: 8, sessions: 1, codexNoQuota: true }, '1540c28c59b9cfa656bbc35c4e6124a1f6932ae47181e0b27ddad62c1b25b57e'],
  [{ seed: 7, sessions: 0 }, 'bc2e35ef139caf6f12e4992b4d7e7aa868622add93ba2b770148ffbc8a6e1618'],
] as const)('matches the R27 session, room and event ledger for %j', (options, expected) => {
  expect(ledgerDigest(options)).toBe(expected);
});

