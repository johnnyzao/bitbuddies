import { expect, it } from 'vitest';
import { queryDay, StatsBook } from '../daystats';
import { seedDemoHistory } from './daystats';
import { GITHUB_TOOL } from '../github';
import { hash32 } from '../hash';
import { compactAgent, toAgentInfo } from '../timeline';
import type { PermissionDecision } from '../types';
import { demoGitHubEvent } from './github';
import { DemoSimulator } from './simulator';

const opening = 220_500;
const fixture = (seed = 731) => new DemoSimulator({ seed, sessions: 9, idPrefix: 'demo:' }, opening);

it('namespaces the rehearsal, publishes an independent display seed and detaches its visible request', () => {
  const office = fixture();
  const who = office.forcePermission(opening, 'question');
  expect(who).toBeDefined();
  const view = office.snapshot(opening);
  expect([...view.agents, ...view.accounts, ...view.rooms].every(({ id }) => id.startsWith('demo:'))).toBe(true);
  expect(new Set(view.agents.map(({ name }) => name)).size).toBe(view.agents.length);
  const target = view.agents.find(({ id }) => id === who)!;
  const question = target.permission!.questions![0];
  const count = question.options.length;
  expect(count).toBeGreaterThan(0);
  expect(target.seed).toBe(hash32(target.id));
  expect(toAgentInfo(compactAgent(target, true))).toMatchObject({
    name: target.name, look: target.look, seed: target.seed, appearanceSeed: target.appearanceSeed,
  });
  const caption = target.activity!.text;
  target.activity!.text = 'Changed outside rehearsal';
  question.options.splice(0);
  const again = office.snapshot(opening).agents.find(({ id }) => id === who)!;
  expect(again.activity?.text).toBe(caption);
  expect(again.permission?.questions?.[0].options).toHaveLength(count);
});

it.each([
  ['allow', 'working', /Approved/], ['deny', 'working', /Denied/], ['terminal', 'waiting', undefined],
] as const)('handles a %s decision only once and keeps the terminal handoff waiting', (behavior, status, caption) => {
  const office = fixture(249);
  const who = office.forcePermission(opening, 'permission')!;
  const read = () => office.snapshot(opening + 100).agents.find(({ id }) => id === who)!;
  const notice = read().permission!;
  expect(read().status).toBe('waiting');
  expect(notice.id.startsWith('demo:')).toBe(true);
  const decision: PermissionDecision = behavior === 'deny' ? { behavior, message: 'Keep the earlier draft' } : { behavior };
  expect(office.decidePermission('missing-request', decision, opening + 103)).toBe(false);
  expect(office.decidePermission(notice.id, decision, opening + 104)).toBe(true);
  expect(office.decidePermission(notice.id, decision, opening + 105)).toBe(false);
  expect(read().status).toBe(status);
  expect(read().permission).toBeUndefined();
  if (caption) expect(read().recent.at(-1)?.text).toMatch(caption);
});

it('validates every answer before publishing the chosen values in the activity stream', () => {
  const office = fixture();
  const id = office.forcePermission(opening, 'question')!;
  const read = () => office.snapshot(opening + 60).agents.find(agent => agent.id === id)!;
  const ticket = read().permission!;
  const [one, many] = ticket.questions!;
  expect(one.multiSelect).toBeFalsy();
  expect(many.multiSelect).toBe(true);
  const decide = (decision: PermissionDecision) => office.decidePermission(ticket.id, decision, opening + 55);
  expect(decide({ behavior: 'allow' })).toBe(false);
  expect(decide({ behavior: 'answer', answers: [{ question: one.index, options: [one.options[0].index] }] })).toBe(false);
  const chosen = [one.options.at(-1)!, ...many.options.slice(0, 2)];
  expect(decide({ behavior: 'answer', answers: [
    { question: one.index, options: [chosen[0].index] },
    { question: many.index, options: chosen.slice(1).reverse().map(({ index }) => index), other: 'Include the cover' },
  ] })).toBe(true);
  expect(read().status).toBe('working');
  expect(read().permission).toBeUndefined();
  const journal = read().recent.at(-1);
  expect(journal?.text).toMatch(/Answered/);
  for (const { label } of chosen) expect(journal?.detail).toContain(label);
  expect(journal?.detail).toContain('Include the cover');
});

it('rejects unsupported Codex controls and removes the request at expiry without inventing a decision', () => {
  const office = fixture(458);
  const who = office.forcePermission(opening, 'question', 'codex')!;
  const read = (at: number) => office.snapshot(at).agents.find(({ id }) => id === who)!;
  const request = read(opening).permission!;
  expect(request.provider).toBe('codex');
  expect(request.questions).toBeUndefined();
  expect(request.suggestions).toBeUndefined();
  for (const decision of [
    { behavior: 'deny', message: '  ' }, { behavior: 'deny', message: 'Review first', interrupt: true },
    { behavior: 'allow', suggestion: 0 }, { behavior: 'answer', answers: [] },
  ] satisfies PermissionDecision[]) {
    expect(office.decidePermission(request.id, decision, opening + 10)).toBe(false);
  }
  office.tick(request.expiresAt - 1);
  expect(read(request.expiresAt - 1).permission?.id).toBe(request.id);
  office.tick(request.expiresAt);
  expect(read(request.expiresAt)).toMatchObject({ status: 'waiting' });
  expect(read(request.expiresAt).permission).toBeUndefined();
  expect(office.decidePermission(request.id, { behavior: 'allow' }, request.expiresAt + 1)).toBe(false);
});

it('accepts a reasoned denial in Codex but keeps the default request on a Claude Code desk', () => {
  const office = fixture(211);
  const codexId = office.forcePermission(opening, 'permission', 'codex');
  const claudeId = office.forcePermission(opening);
  const read = (id: string | undefined, at = opening) => office.snapshot(at).agents.find(agent => agent.id === id);
  const choice = read(codexId)?.permission;
  expect(choice?.provider).toBe('codex');
  expect(read(claudeId)).toMatchObject({ status: 'waiting' });
  expect(read(claudeId)?.provider).toBeUndefined();
  expect(office.decidePermission(choice!.id, { behavior: 'deny', message: 'Keep yesterday’s signed copy' }, opening + 86)).toBe(true);
  const resumed = read(codexId, opening + 86);
  expect(resumed?.status).toBe('working');
  expect(resumed?.permission).toBeUndefined();
  expect(resumed?.recent.at(-1)?.text).toMatch(/Denied/);
});

it('reconciles journal entries, room signals and notifications during a synthetic CI rehearsal', () => {
  const draws = Array.from({ length: 100 }, (_, index) => (index + .5) / 100);
  const choices = (alarm: boolean) => draws.map(draw => demoGitHubEvent(() => draw, { alarm, branch: 'trunk', pr: 27 }).kind);
  expect(new Set(choices(false))).toEqual(new Set(['pr_opened', 'pr_merged', 'ci_failed', 'ci_passed', 'release']));
  expect(choices(true).filter(kind => kind === 'ci_passed').length).toBeGreaterThan(50);
  const office = new DemoSimulator({ seed: 684, sessions: 11, speed: 9 }, opening);
  const signals = new Set<string>();
  let events = 0;
  let notices = 0;
  for (let elapsed = 0; elapsed < 420_000; elapsed += 250) {
    const at = opening + elapsed;
    const batch = office.tick(at);
    const github = batch.feed.filter(entry => entry.activity.tool === GITHUB_TOOL);
    events += github.length;
    notices += batch.notices.filter(notice => github.some(entry => entry.roomId === notice.roomId && entry.agentId === notice.agentId)).length;
    if (batch.changed) for (const room of office.snapshot(at).rooms) {
      if (!room.effect) continue;
      expect(room.effect.until).toBeGreaterThan(at);
      signals.add(room.effect.kind);
    }
  }
  expect(events).toBeGreaterThan(5);
  expect(notices).toBeGreaterThan(5);
  expect(signals).toEqual(new Set(['alarm', 'party']));
});

it('retains Codex input as a queued turn until the working turn finishes', () => {
  const office = fixture(271);
  const lead = office.snapshot(opening).agents.find(row => row.provider === 'codex' && row.kind === 'main')!;
  const message = 'Add a margin note to the agenda.';
  expect(office.receiveMessage(lead.id, message, opening)).toBe(true);
  const recent = (at: number) => office.snapshot(at).agents.find(row => row.id === lead.id)?.recent ?? [];
  expect(recent(opening).some(row => row.detail === message)).toBe(false);
  let seen = false;
  for (let elapsed = 250; elapsed < 360_000; elapsed += 250) {
    const at = opening + elapsed;
    office.tick(at);
    const activity = recent(at);
    const index = activity.findIndex(row => row.detail === message);
    if (index < 0) continue;
    expect(activity[index].at).toBeGreaterThan(opening);
    expect(['done', 'communicate']).toContain(activity[index - 1]?.kind);
    seen = true;
    break;
  }
  expect(seen).toBe(true);
});

it('separates provider accounts and only updates a quota reading with real simulated activity', () => {
  const office = new DemoSimulator({ seed: 1029, sessions: 10, speed: 10 }, opening);
  const initial = office.snapshot(opening);
  const lead = initial.agents.find(actor => actor.kind === 'main' && actor.provider === 'codex')!;
  expect(initial.agents.some(actor => actor.kind === 'main' && !actor.provider && actor.roomId === lead.roomId)).toBe(true);
  expect(initial.accounts.map(row => [row.short, row.provider])).toEqual([['C', undefined], ['D', undefined], ['X', 'codex']]);
  expect(lead).toMatchObject({ canMessage: true, permissionMode: 'on-request', account: '.codex' });
  expect(lead.stats.costUSD).toBeUndefined();
  const quota = (at: number) => office.snapshot(at).accounts.find(row => row.provider === 'codex')!.usage!;
  const earliest = quota(opening);
  expect(earliest.source).toBe('codex');
  expect(earliest.fetchedAt).toBeLessThan(opening);
  const jobs = new Set<string>();
  const profiles = new Set<string>();
  const present = new Set<string>();
  const journal = new Set<string>();
  let temporarilyHidden = false;
  let quotaRecovered = false;
  let closed = 0;
  let completedOpening = false;
  const startingShell = initial.agents.find(actor => actor.status === 'shell')!;
  expect(startingShell.activity?.tool).toBe('ShellWait');
  expect(startingShell.shells?.some(job => job.background)).toBe(true);
  let liveRequestSeen = false;
  for (let elapsed = 0; elapsed <= 610_000; elapsed += 250) {
    const at = opening + elapsed;
    const batch = office.tick(at);
    for (const row of batch.feed) {
      expect(journal.has(row.id)).toBe(false);
      journal.add(row.id);
      if (row.activity.tool === 'ShellDone') {
        closed++;
        completedOpening ||= row.agentId === startingShell.id;
      }
    }
    if (batch.notices.some(row => row.level === 'info' && row.agentId && row.roomId && row.text.startsWith('⏳ '))) jobs.add('notice');
    if (!batch.changed && elapsed % 1_000 !== 0) continue;
    if (elapsed % 1_000 !== 0) continue;
    const snapshot = office.snapshot(at);
    for (const actor of snapshot.agents) {
      if (actor.permission) {
        expect(actor.status).toBe('waiting');
        liveRequestSeen = true;
      }
      if (actor.status === 'idle') expect(actor.shells).toBeUndefined();
      if (actor.status === 'shell') {
        expect(actor.shells?.some(job => job.background)).toBe(true);
        jobs.add('background');
      } else if (actor.status === 'working' && actor.shells?.some(job => !job.background)) jobs.add('foreground');
      if (actor.provider === 'codex') {
        if (actor.kind === 'main') present.add(actor.id);
        else profiles.add(actor.role);
      }
    }
    const next = quota(at);
    expect(next.fetchedAt).toBeLessThanOrEqual(at);
    if (next.noQuota) {
      temporarilyHidden = true;
      expect(next.fiveHour).toBeUndefined();
      expect(next.sevenDay).toBeUndefined();
    } else {
      quotaRecovered ||= temporarilyHidden;
      expect(next.fiveHour?.utilization).toBeGreaterThan(0);
    }
    expect(next.sevenDayOpus).toBeUndefined();
  }
  expect(present.size).toBeGreaterThan(1);
  expect(profiles.size).toBeGreaterThan(0);
  expect([...profiles].every(role => ['reviewer', 'worker', 'explorer'].includes(role))).toBe(true);
  expect(jobs).toEqual(new Set(['background', 'foreground', 'notice']));
  expect(closed).toBeGreaterThan(2);
  expect(completedOpening).toBe(true);
  expect(liveRequestSeen).toBe(true);
  expect(temporarilyHidden).toBe(true);
  expect(quotaRecovered).toBe(true);
  expect(quota(opening + 610_000).fetchedAt).toBeGreaterThan(earliest.fetchedAt);
  const muted = new DemoSimulator({ seed: 803, codexNoQuota: true }, opening)
    .snapshot(opening).accounts.find(row => row.provider === 'codex')!.usage!;
  expect(muted).toEqual({ source: 'codex', fetchedAt: muted.fetchedAt, noQuota: true });
}, 15_000);

it('does not recycle a journal id when reconnecting an equally seeded rehearsal at another start time', () => {
  const observed = new Set<string>();
  for (const startsAt of [481_000, 926_000]) {
    const play = new DemoSimulator({ seed: 1029, speed: 10, sessions: 8, idPrefix: 'demo:' }, startsAt);
    for (let elapsed = 0; elapsed < 70_000; elapsed += 250) {
      for (const event of play.tick(startsAt + elapsed).feed) {
        expect(observed.has(event.id)).toBe(false);
        observed.add(event.id);
      }
    }
  }
  expect(observed.size).toBeGreaterThan(15);
});

it.each([29, 703, 918])('attributes a share of historical tokens but no spending to Codex for seed %i', seed => {
  const at = Date.UTC(2026, 8, 8, 19, 30);
  const day = '2026-09-08';
  const date = (instant: number) => new Date(instant).toISOString().slice(0, 10);
  const book = new StatsBook(date);
  const snapshot = new DemoSimulator({ seed, idPrefix: 'demo:', sessions: 12 }, at).snapshot(at);
  const desk = (name: string) => 'demo:/fixtures/' + name;
  const codexKey = snapshot.accounts.find(account => account.provider === 'codex')!.id;
  const claudeKey = snapshot.accounts.find(account => !account.provider)!.id;
  const agents = [
    { ...snapshot.agents[0], account: codexKey, roomId: desk('proofing') },
    { ...snapshot.agents[1], account: claudeKey, roomId: desk('printing') },
  ];
  seedDemoHistory(book, { agents, accounts: snapshot.accounts, rooms: [
    { id: desk('proofing'), name: 'Proofing' }, { id: desk('printing'), name: 'Printing' },
  ] }, at, 'UTC', seed);
  const report = queryDay(book.list(), day, 'UTC', at);
  const codex = report.accounts.find(account => account.id === codexKey);
  expect(codex?.counts.tokensIn).toBeGreaterThan(0);
  expect(codex?.counts.costUSD).toBe(0);
  expect(report.accounts.filter(account => account.id !== codexKey).some(account => account.counts.costUSD > 0)).toBe(true);
});
