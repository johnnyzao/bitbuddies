import { describe, expect, it, vi } from 'vitest';
import type { PtyInfo } from '../../../shared/types';
import { LazyPtyScreen, PtyWindowState } from './pty-window-state';

const pty = (id: string, agentId: string): PtyInfo => ({ id, agentId, pid: 1, cwd: '/fixture', account: 'work', startedAt: 0 });

describe('PTY window state', () => {
  it('mounts xterm once even if two selections ask for it while the chunk is loading', async () => {
    const screen = { id: 'terminal' };
    const mount = vi.fn(async () => screen);
    const surface = new LazyPtyScreen(mount);
    expect(mount).not.toHaveBeenCalled();
    const first = surface.ready();
    expect(surface.mounted).toBeUndefined();
    expect(surface.ready()).toBe(first);
    expect(await first).toBe(screen);
    expect(surface.mounted).toBe(screen);
    expect(await surface.ready()).toBe(screen);
    expect(mount).toHaveBeenCalledTimes(1);
  });

  it('keeps auto-selection and delayed browser attachment attached to the active target', () => {
    const window = new PtyWindowState();
    window.outside('agent-A');
    const intent = window.newIntent();
    const first = window.bind(pty('one', 'agent-A'), true);
    expect(window.stillWanted(intent)).toBe(true);
    const second = window.bind(pty('two', 'agent-B'), true);
    expect(window.bound(first)).toBe(false);
    expect(window.bound(second)).toBe(true);
    expect(window.claimSelection('agent-A')).toBe(false);
    expect(window.claimSelection('agent-B')).toBe(true);
    expect(window.claimSelection('agent-B')).toBe(false);
    window.refresh({ ...pty('two', 'agent-B'), exitedAt: 80 });
    expect(window.local?.exitedAt).toBe(80);
  });

  it('does not make the old operation current after closing an empty window', () => {
    const window = new PtyWindowState();
    const intent = window.newIntent();
    expect(window.open).toBe(false);
    window.close();
    expect(window.stillWanted(intent)).toBe(false);
    expect(window.local).toBeNull();
    expect(window.external).toBeNull();
  });
});
