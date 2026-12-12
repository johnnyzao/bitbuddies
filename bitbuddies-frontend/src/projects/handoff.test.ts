import { afterEach, describe, expect, it, vi } from 'vitest';
import { reviewTask, takeTaskDraft, recordLaunch, type TaskDraft } from './handoff';

const draft: TaskDraft = { project: 'demo', taskKey: 'issue:org/project#1', engine: 'codex', text: 'Sample title' };
function memory() {
  const values = new Map<string, string>();
  return {
    setItem: (key: string, value: string) => values.set(key, value),
    getItem: (key: string) => values.get(key),
    removeItem: (key: string) => values.delete(key),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('project handoff', () => {
  it('passes the text only to the new tab and consumes it once', () => {
    const storage = memory();
    const replace = vi.fn();
    const tab = { sessionStorage: storage, location: { replace }, opener: {} };
    vi.stubGlobal('window', { open: () => tab });
    vi.stubGlobal('sessionStorage', storage);
    expect(reviewTask(draft)).toBe(true);
    expect(replace).toHaveBeenCalledWith('/?view=chat&new=1&task=1');
    expect(tab.opener).toBeNull();
    expect(takeTaskDraft()).toEqual(draft);
    expect(takeTaskDraft()).toBeUndefined();
  });
  it('does not send anything if the new tab is blocked', () => {
    vi.stubGlobal('window', { open: () => null });
    expect(reviewTask(draft)).toBe(false);
  });
  it('records a launch without copying the user message to local storage', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    recordLaunch({ ...draft, startedAt: 123 }, 'agent-1');
    expect(JSON.parse(setItem.mock.calls[0][1])).toEqual({
      at: 123,
      taskKey: draft.taskKey,
      engine: 'codex',
      agent: 'agent-1',
    });
  });
});
