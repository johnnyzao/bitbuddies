import { describe, expect, it, vi } from 'vitest';
import type { AgentInfo, Notice } from '../../../shared/types';
import { browserAttention, type OfficeAttentionPort } from './browser-attention';
import type { UiContext } from './context';
import { Notifier } from './notify';

const prompt = { level: 'alert', id: 'check-8', agentId: 'reviewer', text: 'Ready to review' } as Notice;

describe('browser delivery', () => {
  it('only asks the browser for permission when undecided and reads its state again on error', async () => {
    class FakeNotification {
      static permission: NotificationPermission = 'denied';
      static requestPermission = vi.fn(async () => {
        FakeNotification.permission = 'granted';
        throw new Error('test prompt closed');
      });
      onclick = null;
      close() {}
    }
    let active = true;
    const port = browserAttention(() => active ? FakeNotification : undefined);
    expect(await port.request()).toBe('denied');
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    FakeNotification.permission = 'default';
    expect(await port.request()).toBe('granted');
    expect(await port.request()).toBe('granted');
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    active = false;
    expect(await port.request()).toBe('unsupported');
  });

  it('focuses and selects before closing a browser notice', () => {
    const actions: string[] = [];
    const created: FakeNotification[] = [];
    class FakeNotification {
      static permission = 'granted' as const;
      static requestPermission = async () => FakeNotification.permission;
      onclick: Notification['onclick'] = null;
      constructor(readonly title: string, readonly options: NotificationOptions) { created.push(this); }
      close() { actions.push('close'); }
    }
    const page = { title: '', hidden: true };
    const port = browserAttention(() => FakeNotification, () => page, () => actions.push('focus'));
    port.setTitle('(2) BitBuddies');
    expect(port.pageHidden()).toBe(true);
    expect(page.title).toBe('(2) BitBuddies');
    port.publishNotice(prompt, () => actions.push('select'));
    expect(created[0].options).toMatchObject({ body: prompt.text, tag: prompt.agentId, icon: '/assets/brand/bitbuddies/icon-32.png' });
    created[0].onclick?.call(created[0] as unknown as Notification, new Event('click'));
    expect(actions).toEqual(['focus', 'select', 'close']);
  });
});

it('keeps the tab on live state and resolves an agent only when a permitted alert is clicked', () => {
  let hidden = false;
  let optedIn = false;
  let live: { agents: { status: AgentInfo['status'] }[] } = { agents: [] };
  let subscriber: (notice: Notice) => void = () => undefined;
  const select = vi.fn();
  const board = { play: vi.fn() };
  const attention: OfficeAttentionPort = {
    pageHidden: () => hidden, permission: () => 'granted', request: async () => 'granted',
    setTitle: vi.fn(), publishNotice: vi.fn(),
  };
  const context = {
    store: { on: (_name: string, subscribe: typeof subscriber) => { subscriber = subscribe; },
      get liveSnapshot() { return live; }, snapshot: { agents: Array(4).fill({ status: 'waiting' }) } },
    get prefs() { return { browserNotifications: optedIn }; },
    agent: (id: string) => id === 'reviewer', select,
  } as unknown as UiContext;
  const notifier = new Notifier(context, board, attention);
  notifier.render();
  notifier.render();
  live = { agents: [{ status: 'idle' }, { status: 'waiting' }] };
  notifier.render();
  expect(vi.mocked(attention.setTitle).mock.calls).toEqual([['BitBuddies'], ['(1) BitBuddies']]);

  subscriber(prompt);
  optedIn = true;
  subscriber(prompt);
  expect(attention.publishNotice).not.toHaveBeenCalled();
  hidden = true;
  subscriber({ ...prompt, level: 'success' });
  subscriber(prompt);
  expect(board.play.mock.calls.map(([cue]) => cue)).toEqual(['chime', 'chime', 'pop', 'chime']);
  expect(attention.publishNotice).toHaveBeenCalledTimes(1);
  expect(select).not.toHaveBeenCalled();
  vi.mocked(attention.publishNotice).mock.calls[0][1]();
  expect(select).toHaveBeenCalledWith({ type: 'agent', id: 'reviewer' }, { focus: true });
});
