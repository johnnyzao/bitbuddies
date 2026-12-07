import { describe, expect, it } from 'vitest';
import type { AgentInfo, PtyInfo } from '../../../shared/types';
import { ptySessionView } from './pty-session-view';

const agent = { id: 'one', name: 'Ada', account: 'work', title: 'Review' } as AgentInfo;
const pty = { id: 'pty-one', agentId: 'one', account: 'work', cwd: '/fixture' } as PtyInfo;

describe('terminal session presentation', () => {
  it('only offers takeover for sessions in another terminal', () => {
    expect(ptySessionView({ kind: 'external', agent, project: 'Ops' })).toMatchObject({
      away: { title: 'Review' }, room: 'Ops', actions: { takeover: true, agent }, tab: 'one',
    });
    expect(ptySessionView({ kind: 'external' })).toMatchObject({ account: undefined, tab: null, away: { title: '' } });
    expect(ptySessionView({ kind: 'interactive', agent, pty, antigravityAvailable: false })).toMatchObject({
      away: null, room: 'Review', actions: { takeover: false, agent }, tab: 'one',
    });
  });

  it('does not expose terminal actions after exit or after losing host access', () => {
    const host = { ...pty, provider: 'antigravity' } as const;
    expect(ptySessionView({ kind: 'interactive', pty: host, antigravityAvailable: true }).actions.antigravity).toBe(host.id);
    const attached = { ...pty, provider: 'claude', attachedJob: 'job1' } as const;
    expect(ptySessionView({ kind: 'interactive', agent, pty: attached, antigravityAvailable: true })).toMatchObject({
      phase: 'attached', label: 'Ada', actions: { agent, antigravity: null },
    });
    for (const info of [{ ...pty, exitedAt: 0 }, host, attached]) {
      expect(ptySessionView({ kind: 'interactive', agent, pty: info, antigravityAvailable: false })).toMatchObject({
        phase: 'ended', actions: { agent: null, antigravity: null },
      });
    }
  });
});
