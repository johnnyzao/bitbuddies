import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import {
  applyChanges, compactSnapshot, diffFrames, emptyFrame, frameOf, keyframeOf, parseTimeline,
  type TimelineAgent, type TimelineChanges, type TimelineRecord,
} from '../../../shared/timeline';
import { fetchTimelineDay, fetchTimelineDays, TimelineReplay } from './timeline';

const start = Date.UTC(2026, 2, 19, 16, 0);
const day = '2026-03-19';
const real = { includeDemo: false };
const withDemo = { includeDemo: true };

function fixtureAgent(id: string, patch: Partial<TimelineAgent> = {}): TimelineAgent {
  return { id, roomId: 'desk', account: 'fixture-account', role: 'Main', look: 'f', kind: 'main',
    status: 'working', startedAt: start, statusSince: start, name: 'Nina', seed: 68, ...patch };
}

function opening() {
  const scene = emptyFrame();
  scene.rooms.set('desk', { id: 'desk', name: 'Desk', path: '/fixture/desk', slot: 2, seed: 50, createdAt: start });
  scene.agents.set('work', fixtureAgent('work', { provider: 'codex', parts: { top: '#777766' } }));
  scene.agents.set('demo:one', fixtureAgent('demo:one', { demo: true, name: 'Theo' }));
  return keyframeOf(scene, start, 1_000);
}

afterEach(() => vi.unstubAllGlobals());

describe('version 1 recording compatibility', () => {
  it('can seek backwards after a limit and preserves disk order when a timestamp is shared', () => {
    const records: TimelineRecord[] = [opening(),
      { t: 'd', at: start + 40, agents: [['work', { status: 'idle' }]] },
      { t: 'd', at: start + 40, agents: [['work', { status: 'waiting', parts: null }]] },
      { t: 'end', at: start + 100, reason: 'limit' },
    ];
    const replay = new TimelineReplay(day, parseTimeline(records.map(row => JSON.stringify(row)).join('\r\n')));
    expect([replay.from, replay.to, replay.hasReal, replay.hasDemo]).toEqual([start, start + 100, true, true]);
    for (const step of [40, 100, 0, 40, 0]) {
      replay.moveTo(start + step);
      const snap = replay.snapshot(start + step, real);
      expect(snap.agents.map(row => [row.status, row.parts])).toEqual(
        step === 100 ? [] : step === 40 ? [['waiting', undefined]] : [['working', { top: '#777766' }]],
      );
      expect(replay.limited).toBe(step === 100);
    }
    expect(replay.snapshot(start, withDemo).agents.map(agent => agent.id)).toEqual(['work', 'demo:one']);
    expect(replay.buckets(withDemo)[0].present).toBe(2);
    expect(replay.peaks(real)).toEqual([{ at: start, present: 1, working: 1 }]);
  });

  it('ignores a damaged line, maintains monotonic timestamps and rejects incomplete new agents', () => {
    const key = opening();
    const raw = [JSON.stringify(key), '{broken', JSON.stringify({ t: 'd', at: start - 60,
      agents: [['missing', { name: 'Orphan' }], ['work', { title: 'Reviewing the plan' }]],
    }), JSON.stringify({ t: 'd', at: start + 80, rooms: [['desk', 5]] })].join('\n');
    const records = parseTimeline(raw);
    expect(records.map(row => row.at)).toEqual([start, start]);
    const replay = new TimelineReplay(day, records);
    replay.moveTo(start);
    expect(replay.snapshot(start, real).agents.map(row => [row.id, row.title])).toEqual([['work', 'Reviewing the plan']]);
  });

  it.each<TimelineChanges>([
    { agents: [['work', null]] },
    { agents: [['work', { title: 'Working on runtime', parts: { hairStyle: 'bob' } }]] },
    { agents: [['work', { appearanceSeed: 11, parts: null, provider: 'claude' }]] },
    { rooms: [['desk', null]] },
    { agents: [['guest', fixtureAgent('guest')]] },
  ])('round-trips an edit via a serialized delta %#', edit => {
    const key = opening();
    const expected = frameOf(key);
    applyChanges(expected, edit);
    const original = frameOf(key);
    const delta = diffFrames(original, expected)!;
    applyChanges(original, JSON.parse(JSON.stringify(delta)));
    expect(original).toEqual(expected);
    expect(diffFrames(original, expected)).toBeNull();
  });

  it('treats a long gap as offline and resumes at the next checkpoint', () => {
    const next = { ...opening(), at: start + 120_000 };
    const replay = new TimelineReplay(day, [opening(), next]);
    for (const [time, size] of [[start - 1, 0], [start, 1], [start + 90_000, 0], [next.at, 1]]) {
      replay.moveTo(time);
      expect(replay.snapshot(time, real).agents).toHaveLength(size);
    }
  });

  it('validates requested dates locally and passes cancellation to a valid archive request', async () => {
    const list = { recording: true, days: [{ day, from: start, to: start + 30, bytes: 42 },
      { day: '2026-02-31', from: start, to: start + 30, bytes: 42 }] };
    const call = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(list))
      .mockResolvedValueOnce(new Response(JSON.stringify(opening())))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', call);
    await expect(fetchTimelineDay('2026-03-40')).rejects.toThrow();
    expect(call).not.toHaveBeenCalled();
    expect(await fetchTimelineDays()).toEqual({ recording: true, days: list.days.slice(0, 1) });
    const { signal } = new AbortController();
    expect(await fetchTimelineDay(day, signal)).toEqual([opening()]);
    expect(call.mock.calls[1]).toEqual([`/api/timeline/${day}`, { signal }]);
    await expect(fetchTimelineDay(day)).rejects.toThrow('404');
  });
});

describe('recorded demonstrations', () => {
  it.each([23, 104, 921])('reconstructs the saved scene in either seek direction for seed %s', seed => {
    const sim = new DemoSimulator({ seed, sessions: 7, idPrefix: 'demo:', codexNoQuota: true }, start);
    const peer = new DemoSimulator({ seed, sessions: 7, idPrefix: 'demo:', codexNoQuota: true }, start);
    const moments = Array.from({ length: 19 }, (_, index) => start + index * 2_000);
    const frames = moments.map(time => {
      sim.tick(time);
      peer.tick(time);
      const frame = compactSnapshot(sim.snapshot(time));
      expect(frame).toEqual(compactSnapshot(peer.snapshot(time)));
      return frame;
    });
    const records = frames.map((frame, i): TimelineRecord => i % 6 === 0
      ? keyframeOf(frame, moments[i], 20_000)
      : { t: 'd', at: moments[i], ...diffFrames(frames[i - 1], frame) });
    const replay = new TimelineReplay(day, records);
    for (const index of [0, 5, 14, 3, 17, 7, 18, 0]) {
      replay.moveTo(moments[index]);
      const result = replay.snapshot(moments[index], withDemo);
      const ids = result.agents.map(agent => agent.id).sort();
      expect(ids).toEqual([...frames[index].agents.keys()].sort());
      expect(replay.snapshot(moments[index], real).agents).toEqual([]);
    }
  });
});
