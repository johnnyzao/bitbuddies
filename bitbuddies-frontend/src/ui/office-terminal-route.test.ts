import { describe, expect, it, vi } from 'vitest';
import { OfficeTerminalRoute } from './office-terminal-route';
import type { AgentInfo } from '../../../shared/types';

function fixture() {
  const permissions = { advertised: true, replaying: false, permitted: true };
  const agent: Pick<AgentInfo, 'kind' | 'provider' | 'acp'> = { kind: 'main', provider: 'codex' };
  const announce = vi.fn();
  const pty = { isOpen: false, agentId: null as string | null, enabled: true,
    antigravityAvailable: false, newAntigravity: vi.fn(async () => {}), showAntigravity: vi.fn(), attachJob: vi.fn(async () => {}),
    ptyOf: vi.fn((): unknown => undefined), openAgent: vi.fn(), close: vi.fn(), newSession: vi.fn(async () => {}) };
  const transcript = { isOpen: false, agentId: null as string | null, open: vi.fn(), close: vi.fn(),
    openStartingCodex: vi.fn(), finishStartingCodex: vi.fn(() => true) };
  const route = new OfficeTerminalRoute({
    agent: id => id === 'missing' ? undefined : agent,
    advertised: () => permissions.advertised, replaying: () => permissions.replaying,
    permitted: () => permissions.permitted, announce,
  }, pty, transcript);
  return { agent, permissions, announce, pty, transcript, route };
}

describe('office terminal window routing', () => {
  it('opens the acknowledged launch before an agent exists and respects transcript access', () => {
    const { pty, transcript, route, permissions } = fixture();
    const launch = { id: 'tab', project: 'example', text: 'First prompt', at: 1 };
    const leaveProjects = vi.fn();
    permissions.permitted = false;
    expect(route.openStartingCodex(launch, leaveProjects)).toBe(false);
    expect(leaveProjects).not.toHaveBeenCalled();
    permissions.permitted = true;
    expect(route.openStartingCodex(launch, leaveProjects)).toBe(true);
    expect(leaveProjects).toHaveBeenCalledBefore(transcript.openStartingCodex);
    expect(pty.close).toHaveBeenCalledOnce();
    expect(transcript.openStartingCodex).toHaveBeenCalledWith(launch, undefined);
    expect(route.finishStartingCodex('tab', 'new-agent')).toBe(true);
    expect(transcript.finishStartingCodex).toHaveBeenCalledWith('tab', 'new-agent');
    permissions.replaying = true;
    expect(route.finishStartingCodex('tab', 'new-agent')).toBe(false);
  });

  it('prefers an existing PTY, then an offered transcript, then an interactive main session', () => {
    const { pty, transcript, route, permissions } = fixture();
    route.open('first');
    expect(pty.close).toHaveBeenCalledOnce();
    expect(transcript.open).toHaveBeenCalledWith('first', undefined);
    pty.ptyOf.mockReturnValueOnce({ id: 'pty' });
    route.open('second');
    expect(pty.openAgent).toHaveBeenCalledWith('second');
    permissions.advertised = false;
    route.open('third');
    expect(pty.openAgent).toHaveBeenCalledWith('third');
  });

  it('opens the transcript for an external Antigravity terminal without taking over', () => {
    const { agent, pty, transcript, permissions, announce, route } = fixture();
    agent.provider = 'antigravity';
    route.open('first');
    route.keyboard('second');
    expect(transcript.open.mock.calls).toEqual([['first', undefined], ['second']]);
    permissions.advertised = false;
    route.open('third');
    expect(pty.openAgent).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('keeps denied or unknown keyboard routes closed', () => {
    const { pty, transcript, permissions, announce, route } = fixture();
    pty.enabled = false;
    permissions.permitted = false;
    route.keyboard('first');
    expect(announce).toHaveBeenLastCalledWith('blocked');
    permissions.permitted = true;
    route.keyboard('missing');
    expect(announce).toHaveBeenLastCalledWith('absent');
    expect(transcript.open).not.toHaveBeenCalled();
    expect(pty.openAgent).not.toHaveBeenCalled();
  });

  it('closes the visible window and does not offer read-only from a replay', () => {
    const { pty, transcript, permissions, route } = fixture();
    pty.isOpen = true;
    pty.agentId = 'running';
    route.keyboard(null);
    expect(pty.close).toHaveBeenCalledOnce();
    route.toggle('running');
    expect(transcript.close).toHaveBeenCalledOnce();
    pty.enabled = false;
    permissions.replaying = true;
    expect(route.available).toBe(false);
  });

  it('opens the transcript of an Antigravity session that BitBuddies runs over ACP', () => {
    const { pty, agent, announce, transcript, route } = fixture();
    agent.provider = 'antigravity';
    agent.acp = true;
    route.open('acp');
    expect(transcript.open).toHaveBeenCalledWith('acp', undefined);
    expect(pty.openAgent).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('opens the managed Antigravity PTY even when native Claude PTYs are disabled', () => {
    const { pty, agent, announce, transcript, route } = fixture();
    pty.enabled = false;
    pty.antigravityAvailable = true;
    agent.provider = 'antigravity';
    pty.ptyOf.mockReturnValue({ id: 'ag-managed' });
    route.keyboard('running');
    expect(pty.openAgent).toHaveBeenCalledWith('running');
    expect(transcript.open).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });
});
