import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { compactSnapshot, diffFrames, emptyFrame, keyframeOf, parseTimeline, type TimelineAgent, type TimelineRecord } from '../../../shared/timeline';
import { TimelineReplay } from './timeline';

const day = '2026-06-08';
const t0 = Date.UTC(2026, 5, 8, 15, 20);
const minute = 60_000;
const t = (m: number) => t0 + m * minute;
const lead: TimelineAgent = { id: 'editor-17', roomId: 'desk', account: 'studio', role: 'Main', look: 'm', kind: 'main',
  status: 'working', startedAt: t0, statusSince: t0, name: 'Isco', seed: 70 };
const helper: TimelineAgent = { ...lead, id: 'demo:helper', roomId: 'demo:desk', account: 'demo:studio', demo: true };

function first() {
  const opening = emptyFrame();
  for (const [prefix, demo] of [['', undefined], ['demo:', true]] as const) {
    const desk = prefix + 'desk';
    opening.rooms.set(desk, { id: desk, path: '/fixtures/' + desk, slot: opening.rooms.size, name: desk, seed: 70, createdAt: t0, demo });
    const studio = prefix + 'studio';
    opening.accounts.set(studio, { id: studio, short: 'P', name: studio, color: '#334455', sessions: 1, usageStatus: 'ok', demo });
  }
  opening.agents.set(lead.id, { ...lead, activity: { kind: 'edit', at: t0, text: 'Open the draft', icon: '…' } });
  opening.agents.set(helper.id, helper);
  return keyframeOf(opening, t0, 4 * minute);
}
const onlyLive = { includeDemo: false };
const wholeOffice = { includeDemo: true };

it('removes future activities on reverse seek and filters seeded people, project rooms and accounts together', () => {
  const open = first();
  const records = [
    open,
    { t: 'd', at: t(1), agents: [[lead.id, { activity: { kind: 'edit', at: t(1), text: 'Pencil a correction', icon: '…' } }]] },
    { t: 'd', at: t(2), agents: [[lead.id, { status: 'waiting', waitingFor: 'review the proof' }]] },
    { t: 'd', at: t(3), agents: [[lead.id, { status: 'idle', waitingFor: null,
      activity: { kind: 'done', at: t(3), text: 'Finish the edit', icon: '…' } }]] },
    { t: 'end', at: t(6) }, { ...open, at: t(21) },
  ] satisfies TimelineRecord[];
  const replay = new TimelineReplay(day, parseTimeline(records.map(row => JSON.stringify(row)).join('\n')));
  expect([replay.hasReal, replay.hasDemo]).toEqual([true, true]);
  replay.moveTo(t(3.2));
  const later = replay.snapshot(t(3.2), onlyLive);
  expect(later.agents[0].recent.map(row => row.text)).toEqual(['Open the draft', 'Pencil a correction', 'Finish the edit']);
  expect(later.agents[0].waitingFor).toBeUndefined();
  replay.moveTo(t(2.2));
  const earlier = replay.snapshot(t(2.2), onlyLive);
  expect(earlier.agents[0]).toMatchObject({ status: 'waiting', waitingFor: 'review the proof' });
  expect(earlier.agents[0].recent.map(row => row.text)).toEqual(['Open the draft', 'Pencil a correction']);
  expect(earlier.rooms.map(row => row.id)).toEqual(['desk']);
  expect(earlier.accounts.map(row => row.id)).toEqual(['studio']);
  expect(earlier).toMatchObject({ serverTime: t(2.2), meta: { demo: false, terminal: false } });
  expect(earlier.rev).toBeGreaterThan(later.rev);
  const all = replay.snapshot(t(2.2), wholeOffice);
  expect([all.meta.demo, all.agents.length, all.rooms.length, all.accounts.length]).toEqual([true, 2, 2, 2]);
  replay.moveTo(t(15));
  expect(replay.snapshot(t(15), wholeOffice).agents).toEqual([]);
  replay.moveTo(t(21));
  expect(replay.snapshot(t(21), onlyLive).agents.map(row => row.id)).toEqual([lead.id]);
});

it('counts one final agent state per patch and keeps stopped minutes out of peak selection', () => {
  const open = first();
  const replay = new TimelineReplay(day, [
    open,
    { t: 'd', at: t(1), agents: [[lead.id, { status: 'idle' }], [lead.id, { status: 'waiting' }], [helper.id, null]] },
    { t: 'end', at: t(3) },
    { ...open, at: t(28), agents: [{ ...lead, status: 'idle' }, helper] },
  ]);
  const all = replay.buckets(wholeOffice);
  const real = replay.buckets(onlyLive);
  expect(all[0]).toEqual({ at: t0, present: 2, working: 2, waiting: 0 });
  expect(real[0]).toEqual({ at: t0, present: 1, working: 1, waiting: 0 });
  for (const buckets of [all, real]) {
    expect(buckets[2]).toEqual({ at: t(2), present: 1, working: 0, waiting: 1 });
    expect(buckets[14]).toEqual({ at: t(14), present: 0, working: 0, waiting: 0 });
  }
  expect(replay.peaks(wholeOffice)).toEqual([{ at: t0, present: 2, working: 2 }, { at: t(28), present: 2, working: 1 }]);
  expect(replay.peaks(onlyLive)).toEqual([{ at: t0, present: 1, working: 1 }]);
});

it('seeks to simulator captions and job markers, not merely the correct roster, across full checkpoints', () => {
  const office = new DemoSimulator({ seed: 564, speed: 8, sessions: 9, idPrefix: 'demo:' }, t0);
  const live = (snapshot: ReturnType<DemoSimulator['snapshot']>) => snapshot.agents
    .map(row => [row.id, row.status, row.activity?.text?.slice(0, 200), row.shells?.map(job => [job.id, job.kind])])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  const frames = Array.from({ length: 151 }, (_, index) => {
    const at = t0 + 1_000 * index;
    office.tick(at);
    const snap = office.snapshot(at);
    return { at, compact: compactSnapshot(snap), snapshot: snap };
  });
  const written: TimelineRecord[] = frames.map(({ at, compact }, index) => index % 20 === 0
    ? keyframeOf(compact, at, 20_000)
    : { t: 'd', at, ...diffFrames(frames[index - 1].compact, compact) });
  const replay = new TimelineReplay(day, parseTimeline(written.map(record => JSON.stringify(record)).join('\n')));
  for (const index of [0, 41, 79, 19, 150, 100, 92, 3, 121]) {
    const { at, snapshot } = frames[index];
    replay.moveTo(at);
    expect(live(replay.snapshot(at, wholeOffice))).toEqual(live(snapshot));
  }
});
