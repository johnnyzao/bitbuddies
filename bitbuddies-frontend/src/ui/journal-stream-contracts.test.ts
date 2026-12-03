import { afterEach, expect, it, vi } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { getLocale, setLocale } from '../../../shared/i18n';
import type { FeedItem, OfficeSnapshot } from '../../../shared/types';
import type { SocialEvent } from '../world/api';
import type { UiContext } from './context';
import { FeedPanel } from './feed';
import { fixtureElement, officeElements } from './test-support/office-elements';

const now = Date.UTC(2026, 6, 28, 10, 9);
const defaultLocale = getLocale();
afterEach(() => {
  setLocale(defaultLocale);
  vi.unstubAllGlobals();
});

function harness() {
  const { document, frame } = officeElements();
  const base = new DemoSimulator({ seed: 2933, sessions: 9 }, now).snapshot(now);
  const a = base.agents[0];
  const b = { ...base.agents[1], account: 'second-account' };
  let snapshot: OfficeSnapshot = { ...base, agents: [a, b] };
  let open = true;
  let receive!: (items: FeedItem[]) => void;
  let social!: (event: SocialEvent) => void;
  const prefs = { hiddenAccounts: [] as string[] };
  const ctx = {
    store: { feed: [], get snapshot() { return snapshot; }, on(name: string, handler: typeof receive) { if (name === 'feed') receive = handler; } },
    world: { onSocialEvent(callback: typeof social) { social = callback; } },
    agent: (id: string) => snapshot.agents.find(actor => actor.id === id),
    account: (id: string) => snapshot.accounts.find(account => account.id === id),
    isPanelOpen: () => open, prefs,
    invalidate: () => panel.render(),
  } as unknown as UiContext;
  const panel = new FeedPanel(ctx);
  const node = fixtureElement(panel.el);
  document.body.append(node);
  const element = (selector: string) => node.querySelector(selector)!;
  const caption = (i: number) => 'Ledger card ' + i;
  const entry = (i: number, actor = a): FeedItem => ({
    id: 'card-' + i, agentId: actor.id, agentName: actor.name, roomId: actor.roomId, roomName: 'Editorial Studio',
    activity: { id: 'revision-' + i, text: caption(i), at: now + i, icon: '…', kind: 'edit' },
  });
  const held = () => element('.ui-feed__new');
  const scroller = element('.ui-feed__scroll');
  const rows = () => node.querySelectorAll('.ui-feed__text').map(row => row.textContent);
  return { a, b, element, scroller, held, rows, entry, frame, prefs, caption,
    append: (items: FeedItem[]) => receive(items), social: (event: SocialEvent) => social(event),
    depart: () => { snapshot = { ...snapshot, agents: [] }; panel.render(); },
    visible: (visible: boolean) => { open = visible; panel.render(); }, refresh: () => panel.render(),
  };
}

it('keeps only the visible social tail after a mixed backlog and preserves portraits when actors leave', () => {
  const feed = harness();
  feed.append([feed.entry(0)]);
  feed.scroller.scrollHeight = 900;
  feed.scroller.clientHeight = 200;
  feed.scroller.scrollTop = 90;
  feed.scroller.dispatch('scroll');
  const first = 60;
  feed.append(Array.from({ length: first }, (_, index) => feed.entry(index + 1)));
  for (let n = first + 1; n <= 114; n++) feed.social({
    id: 'gesture-' + n, place: 'Reading room', text: feed.caption(n), icon: '…', agentId: feed.b.id, at: now + n,
  });
  expect(feed.rows()).toEqual([feed.caption(0)]);
  expect(feed.held().textContent).toBe('99 new');
  feed.prefs.hiddenAccounts.push(feed.b.account);
  feed.refresh();
  expect(feed.held().textContent).toBe('60 new');
  feed.depart();
  feed.prefs.hiddenAccounts.length = 0;
  feed.refresh();
  feed.held().click();
  feed.frame(22);
  expect(feed.rows()).toEqual(Array.from({ length: 50 }, (_, index) => feed.caption(65 + index)));
  expect(feed.element('.ui-feed__row').querySelector('img')).not.toBeNull();
  expect(feed.held().hidden).toBe(true);
});

it.each([
  ['en', 'Running a command', 'Writing a response'],
  ['pt-PT', 'A executar um comando', 'A escrever uma resposta'],
] as const)('uses the %s captions in journal rows and in the collapsed ticker without translating command details', (locale, command, response) => {
  setLocale(locale);
  const feed = harness();
  const action = feed.entry(4);
  const reply = feed.entry(5);
  Object.assign(action.activity, { text: 'Running a command', detail: 'npm run fixture:compose' });
  reply.activity.text = 'Writing a response';
  feed.append([action, reply]);
  expect(feed.rows()).toEqual([command, response]);
  expect(feed.element('.ui-feed__row').title).toContain('npm run fixture:compose');
  feed.visible(false);
  expect(feed.element('.ui-feed__ticker').textContent).toContain(response);
});
