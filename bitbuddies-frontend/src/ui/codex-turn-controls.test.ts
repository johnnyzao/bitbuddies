import { afterEach, expect, it, vi } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import type { UiContext } from './context';
import type { CodexTab, CodexWorkspace } from './codex-workspace';
import { CodexTurnControls, turnActivity } from './codex-turn-controls';

class NodeStub extends EventTarget {
  children: NodeStub[] = [];
  value = '';
  disabled = false;
  onclick?: () => void;
  constructor(readonly tag: string) { super(); }
  setAttribute() {}
  append(...items: NodeStub[]) { this.children.push(...items.filter(item => item instanceof NodeStub)); }
  replaceChildren() { this.children = []; }
  querySelectorAll(tag: string): NodeStub[] {
    return this.children.flatMap(child => [...(tag.startsWith(child.tag) ? [child] : []), ...child.querySelectorAll(tag)]);
  }
}

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  vi.stubGlobal('document', { createElement: (tag: string) => new NodeStub(tag) });
  const agent = { id: 'a', recent: [{ at: 300 }, { at: 200 }] } as AgentInfo;
  const tab: CodexTab = { id: 'tab', project: 'p', thread: 'thread', status: 'working', workId: 'w',
    startedAt: 10, canInterrupt: true, error: null, intervention: null, messages: [] };
  const act = vi.fn();
  const workspace = { tabFor: () => tab, available: () => true, act } as unknown as CodexWorkspace;
  const controls = new CodexTurnControls({ now: () => 90_000 } as UiContext, workspace, vi.fn());
  const render = () => controls.render(agent)?.el as unknown as NodeStub;
  return { render, agent, tab, act, controls };
}

it('leaves silent turns running until the user confirms an interruption of the exact turn', () => {
  const { render, agent, act } = fixture();
  expect(turnActivity(agent, 10)).toBe(300);
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal('window', { confirm });
  const [button] = render().querySelectorAll('button');
  expect(act).not.toHaveBeenCalled();
  button.onclick!();
  expect(act).not.toHaveBeenCalled();
  button.onclick!();
  expect(act).toHaveBeenCalledExactlyOnceWith('/tab/interrupt', { work: 'w', thread: 'thread' });
});

it('preserves a direct answer across refreshes and allows the same question to reopen', () => {
  const { render, controls, tab, act } = fixture();
  tab.status = 'waiting';
  tab.intervention = { id: 'decision', title: 'Codex asked a question', detail: '', expiresAt: 95_000,
    questions: [{ id: 'q', label: 'Name', secret: false, other: true, options: [] }] };
  render().querySelectorAll('input')[0].value = 'Test';
  render().querySelectorAll('form')[0].dispatchEvent(new Event('submit'));
  expect(act).toHaveBeenCalledExactlyOnceWith('/tab/decision', { id: 'decision', accept: true, answers: { q: 'Test' } });
  controls.render(undefined);
  expect(render().querySelectorAll('input')[0].value).toBe('');
  tab.intervention.expiresAt = 89_999;
  expect(render().querySelectorAll('button').every(button => button.disabled)).toBe(true);
});
