import { afterEach, expect, it, vi } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { setLocale } from '../../../shared/i18n';
import type { FeedItem, OfficeSnapshot } from '../../../shared/types';
import { setAccess } from '../net/access';
import type { SocialEvent } from '../world/api';
import type { UiContext } from './context';
import { FeedPanel } from './feed';
import { fixtureElement, officeElements } from './test-support/office-elements';

const time = Date.UTC(2026, 8, 24, 16, 23);

function prepare() {
  const { document, frame } = officeElements();
  const demo = new DemoSimulator({ seed: 394, sessions: 5 }, time).snapshot(time);
  const actor = demo.agents.find(row => row.kind === 'main')!;
  const room = demo.rooms.find(row => row.id === actor.roomId)!;
  let live: OfficeSnapshot = { ...demo, agents: [actor] };
  let feed: ((events: FeedItem[]) => void) | undefined;
  let social: ((event: SocialEvent) => void) | undefined;
  let open = true;
  const prefs = { hiddenAccounts: [] as string[] };
  const select = vi.fn();
  let panel: FeedPanel;
  const ctx = {
    store: { feed: [], get snapshot() { return live; }, mock: false, replaying: false,
      room: (id: string) => live.rooms.find(row => row.id === id),
      on: (kind: string, handler: (events: FeedItem[]) => void) => { if (kind === 'feed') feed = handler; },
    },
    world: { onSocialEvent: (fn: (event: SocialEvent) => void) => { social = fn; } },
    select, prefs, isPanelOpen: () => open,
    agent: (id: string) => live.agents.find(row => row.id === id),
    account: (id: string) => live.accounts.find(row => row.id === id),
    invalidate: () => panel.render(), togglePanel: () => { open = !open; panel.render(); },
  };
  panel = new FeedPanel(ctx as unknown as UiContext);
  const node = fixtureElement(panel.el);
  document.body.append(node);
  panel.render();
  const entry = (index: number, label = `Synthetic activity ${index}`, account = actor.account): FeedItem => ({
    id: `record-${index}`, agentId: actor.id, roomId: room.id, agentName: actor.name, roomName: room.name, account,
    activity: { id: `activity-${index}`, at: time + index * 1000, text: label, icon: '…', kind: 'other' },
  });
  return {
    document, frame, panel, actor, room, entry, select, prefs,
    node: (selector: string) => node.querySelector(selector)!,
    rows: () => node.querySelectorAll('.ui-feed__text').map(el => el.textContent),
    emit: (events: FeedItem[]) => feed?.(events),
    social: (event: SocialEvent) => social?.(event),
    depart: () => { live = { ...live, agents: [] }; panel.render(); },
    clearRoom: () => { live = { ...live, agents: [], rooms: [] }; panel.render(); },
  };
}

afterEach(() => {
  setLocale('en');
  setAccess(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('holds the visible feed while reading, then follows the latest 50 items without losing the unread count', () => {
  const feed = prepare();
  const scroller = feed.node('.ui-feed__scroll');
  feed.emit([feed.entry(1, 'Visible before reading')]);
  expect(feed.rows()).toEqual(['Visible before reading']);
  scroller.scrollHeight = 600;
  scroller.clientHeight = 100;
  scroller.scrollTop = 100;
  scroller.dispatch('scroll');
  feed.emit(Array.from({ length: 64 }, (_, position) => feed.entry(position + 2)));
  const counter = feed.node('.ui-feed__new');
  expect(counter.hidden).toBe(false);
  expect(counter.textContent).toBe('64 new');
  expect(feed.rows()).toEqual(['Visible before reading']);
  counter.click();
  feed.frame(16);
  expect(feed.rows()).toHaveLength(50);
  expect(feed.rows().at(-1)).toBe('Synthetic activity 65');
  expect(feed.rows()[0]).toBe('Synthetic activity 16');
  expect(counter.hidden).toBe(true);
  expect(scroller.scrollTop).toBe(600);
});

it('resolves row navigation against the present agent and then falls back to the same room', () => {
  const feed = prepare();
  feed.emit([feed.entry(7, 'Using a tool')]);
  const row = feed.node('.ui-feed__row');
  row.querySelector('.ui-feed__text')!.click();
  expect(feed.select).toHaveBeenLastCalledWith({ type: 'agent', id: feed.actor.id }, { focus: true });
  feed.depart();
  row.click();
  expect(feed.select).toHaveBeenLastCalledWith({ type: 'room', id: feed.room.id }, { focus: true });
  feed.clearRoom();
  row.click();
  expect(feed.select).toHaveBeenCalledTimes(2);
  row.focus();
  feed.panel.setExpanded(false);
  expect(feed.document.activeElement).toBe(feed.node('.ui-feed__title'));
  expect(feed.node('.ui-feed__scroll').inert).toBe(true);
});

it('localizes a fixed activity but leaves the command detail intact and filters both local and received events', () => {
  setLocale('pt-PT');
  const feed = prepare();
  const item = feed.entry(8, 'Using a tool');
  item.activity.detail = 'npm run fixture:report';
  feed.emit([item, feed.entry(9, 'Something from another account', 'other')]);
  expect(feed.rows()).toContain('A usar uma ferramenta');
  expect(feed.node('.ui-feed__row').title).toContain('npm run fixture:report');
  feed.social({ id: 'social:fixture', agentId: feed.actor.id, place: 'Hall', text: 'Friendly game', icon: '·', at: time });
  expect(feed.rows()).toContain('Friendly game');
  feed.prefs.hiddenAccounts.push(feed.actor.account);
  feed.panel.render();
  expect(feed.rows()).toEqual(['Something from another account']);
  expect(feed.node('.ui-feed__filter').hidden).toBe(false);
});
