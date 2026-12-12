import { expect, it, vi } from 'vitest';
import { ChatLaunchController } from './chat-launch-controller';
import type { StartingCodexChat } from './context';

function fixture() {
  const chat: StartingCodexChat = { id: 'tab', project: 'Work', text: 'Write notes', at: 10 };
  const launch = { project: 'Work', chat, reveal: false, opened: true };
  const tab = { id: 'tab', project: 'Work', status: 'working', thread: null as string | null, error: null as string | null };
  const finishStartingCodex = vi.fn(() => false);
  const select = vi.fn();
  const workspace = { data: { tabs: [tab] }, agentFor: vi.fn(() => tab.thread ? { id: 'agent' } : undefined) };
  const launches = new Map([['tab', launch]]);
  const controller = Object.assign(Object.create(ChatLaunchController.prototype), {
    ctx: { now: () => 50_000, invalidate: vi.fn(), select, terminals: { finishStartingCodex } },
    workspace, launches, failures: [], startedTasks: new Map(), hostLaunches: new Map(),
    saveLaunches: vi.fn(),
  }) as { revealCodex(): boolean; codexLaunch(project: string, engine: string): unknown; failures: unknown[] };
  return { controller, launches, launch, tab, finishStartingCodex, select };
}

it('keeps an unconfirmed start and associates the original tab without replacing another conversation', () => {
  const { controller, launches, launch, tab, finishStartingCodex, select } = fixture();
  expect(controller.revealCodex()).toBe(false);
  expect(launch.chat.uncertain).toBe(true);
  expect(launches.has('tab')).toBe(true);
  tab.thread = 'late-thread';
  expect(controller.revealCodex()).toBe(false);
  expect(launches.has('tab')).toBe(false);
  expect(finishStartingCodex).toHaveBeenCalledExactlyOnceWith('tab', 'agent');
  expect(select).not.toHaveBeenCalled();
});

it('releases a failed start without requiring the server tab to close and retains the original prompt', () => {
  const { controller, launches, tab, finishStartingCodex } = fixture();
  tab.status = 'idle';
  tab.error = 'Startup failed';
  expect(controller.revealCodex()).toBe(false);
  expect(controller.codexLaunch('Work', 'codex')).toBeUndefined();
  expect(controller.failures).toMatchObject([{ id: 'tab', text: 'Write notes', error: 'Startup failed' }]);
  expect(launches.size).toBe(0);
  expect(finishStartingCodex).not.toHaveBeenCalled();
});
