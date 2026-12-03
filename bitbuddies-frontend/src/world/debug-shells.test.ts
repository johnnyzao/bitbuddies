import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { ageDebugJobs, applyDebugJobs, debugJobs, finishDebugJobs, spawnJobInputs } from './debug-shells';

const now = () => 180_000;
const agent = (status: AgentInfo['status']): AgentInfo => ({
  id: 'fixture', kind: 'main', name: 'Test', look: 'f', role: 'Main agent', sessionId: 'session', roomId: 'room',
  account: 'account', startedAt: 0, lastEventAt: 0, statusSince: 2000, status, recent: [], tasks: [], seed: 1,
  stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
});

describe('diagnostic command timeline', () => {
  it('keeps waiting status and uses the oldest finite start when switching to shell status', () => {
    let serial = 0;
    const jobs = debugJobs([
      { background: true, startedAt: NaN }, { id: 'front', background: false, startedAt: 25 }, { ageMinutes: 1, ageSeconds: 2 },
    ], () => `cmd${++serial}`, now);
    expect(jobs.map(job => job.id)).toEqual(['cmd1', 'front', 'cmd2']);
    expect(jobs[2].startedAt).toBe(118000);
    const prompted = agent('waiting');
    applyDebugJobs(prompted, jobs, now);
    expect([prompted.status, prompted.statusSince, prompted.shells]).toEqual(['waiting', 2000, jobs]);
    const working = agent('working');
    applyDebugJobs(working, jobs, now);
    expect([working.status, working.statusSince]).toEqual(['shell', 25]);
    applyDebugJobs(working, [], now);
    expect([working.status, working.statusSince]).toEqual(['idle', now()]);
  });

  it('ages and completes jobs in start order, leaving the correct next activity and command status', () => {
    const session = agent('working');
    const jobs = debugJobs(spawnJobInputs({ count: 2, label: 'Test build', ageMinutes: 1 }), () => 'cmd', now);
    applyDebugJobs(session, jobs, now);
    ageDebugJobs(session, 1000);
    finishDebugJobs(session, 'finish-one', now(), 'completed', false, 'idle');
    expect(session.status).toBe('shell');
    expect(session.shells?.map(job => job.label)).toEqual(['Test build (2)']);
    expect(session.activity?.durationMs).toBe(61000);
    finishDebugJobs(session, 'finish-all', now(), 'killed', true, 'idle');
    expect(session.status).toBe('idle');
    expect(session.shells).toEqual([]);
    expect(session.recent.map(event => event.id)).toEqual(['finish-one', 'finish-all']);
    expect(session.activity?.durationMs).toBeUndefined();
  });
});
