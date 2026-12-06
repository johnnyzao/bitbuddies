// Activity feed (recollectable bottom panel): latest office events, from the oldest to the most recent.
import { partsKey } from '../../../shared/appearance';
import type { AgentInfo, FeedItem } from '../../../shared/types';
import { access, isLoopbackHostname } from '../net/access';
import { attachScrollbar } from './component-motion';
import type { UiComponent, OfficeViewContext } from './context';
import { h, setHidden, setText } from './dom';
import { attachFeedHeader } from './feed-header';
import { FeedLedger } from './feed-ledger';
import { FeedViewport } from './feed-viewport';
import { attachFeedRows, type FeedAgentMeta } from './feed-row-list';
import { officeIsEmpty } from './overlays';
import { createSessionReplay } from './session-replay';
import { tr } from '../../../shared/i18n';
import type { SocialEvent } from '../world/api';

function socialFeedLine(event: SocialEvent, agent: AgentInfo): FeedItem {
  const { id, place: roomName, text, at, icon } = event;
  return {
    activity: { id, at, icon, text, kind: 'other' },
    agentId: agent.id, agentName: agent.name, roomId: agent.roomId, account: agent.account,
    roomName, id,
  };
}

export function feedText({ activity }: FeedItem): string {
  if (activity.tool === 'CodexApproval') {
    if (activity.text === 'Approval confirmed') return tr("Approval confirmed");
    if (activity.text === 'Denial confirmed') return tr("Denial confirmed");
  }
  // The backend sends fixed English activity labels. Localize them for the viewer,
  // while leaving custom activity descriptions and command details intact.
  switch (activity.text) {
    case 'New instruction': return tr("New instruction");
    case 'Writing a response': return tr("Writing a response");
    case 'Reading a file': return tr("Reading a file");
    case 'Editing a file': return tr("Editing a file");
    case 'Searching': return tr("Searching");
    case 'Delegating a task': return tr("Delegating a task");
    case 'Asking for an answer': return tr("Asking for an answer");
    case 'Running a command': return tr("Running a command");
    case 'Using a tool': return tr("Using a tool");
    case 'Turn completed': return tr("Turn completed");
    default: return activity.text;
  }
}

export class FeedPanel implements UiComponent {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private readonly rows: ReturnType<typeof attachFeedRows>;
  private readonly ledger = new FeedLedger(event => this.accountOf(event));
  private readonly viewport = new FeedViewport();
  private readonly head: ReturnType<typeof attachFeedHeader>;
  private scroller: HTMLElement;
  private empty: HTMLElement;
  /** Appearance/account of agents with saved events (feed survives the agent's exit). */
  private meta = new Map<string, FeedAgentMeta>();

  constructor(private ctx: OfficeViewContext) {
    this.list = h('ol', { class: 'ui-feed__list', role: 'log', attrs: { 'aria-label': tr("Recent events"), 'aria-live': 'off' } });
    this.rows = attachFeedRows(this.list, ctx, {
      describe: feedText,
      account: event => this.accountOf(event),
      appearance: (id, initial) => this.meta.get(id) ?? (initial ? this.metaFromStore(id) : undefined),
    });
    this.empty = h('p', { class: 'ui-feed__empty', text: tr("Check this feed for what the agents are doing.") });
    const replay = ctx.visit ? undefined : createSessionReplay();
    const eventsId = 'ui-feed-events';
    const scroller = this.scroller = h('div', { class: 'ui-feed__scroll', attrs: { id: eventsId } }, this.list, this.empty);
    this.head = attachFeedHeader(eventsId, {
      toggle: () => ctx.togglePanel('feed'),
      follow: () => this.resume(),
      replay: () => void replay?.open(),
    });
    const feedScroll = attachScrollbar(scroller, tr("Bit Tape"), ctx.signal);
    scroller.addEventListener('scroll', () => {
      this.viewport.measure(scroller);
      this.ctx.invalidate();
    });
    this.el = h(
      'section',
      { class: 'ui-panel ui-feed', attrs: { 'aria-label': tr("Bit Tape"), id: 'ui-feed' } },
      this.head.el,
      feedScroll.el,
    );
    // Pause scrolling while the mouse is on the list.
    const pointer = (inside: boolean) => {
      this.viewport.pointer(inside);
      this.ctx.invalidate();
    };
    scroller.addEventListener('mouseenter', () => pointer(true));
    scroller.addEventListener('mouseleave', () => pointer(false));

    const offFeed = ctx.store.on('feed', (fresh) => {
      this.appendPending(fresh);
      ctx.invalidate();
    });
    ctx.signal?.addEventListener('abort', offFeed, { once: true });
    this.ledger.seed(ctx.store.feed);
    this.pruneMeta();
    // Matches and bets resolved in the office (social life) enter the feed as local events.
    if (!ctx.visit) ctx.world.onSocialEvent?.(event => {
      const actor = ctx.agent(event.agentId);
      if (actor) {
        this.appendPending([socialFeedLine(event, actor)]);
        ctx.invalidate();
      }
    });
  }

  setExpanded(open: boolean): void {
    this.head.expanded(open, this.scroller);
  }

  render(): void {
    for (const a of this.ctx.store.snapshot?.agents ?? []) {
      const m = this.meta.get(a.id);
      const seed = a.appearanceSeed ?? a.seed;
      if (!m || m.seed !== seed || m.look !== a.look || m.kind !== a.kind || m.account !== a.account || partsKey(m.parts) !== partsKey(a.parts)) {
        this.meta.set(a.id, { seed, look: a.look, kind: a.kind, account: a.account, parts: a.parts });
      }
    }
    const open = this.ctx.isPanelOpen('feed');
    if (this.ledger.hasWaiting && this.viewport.acceptsEntries(open)) this.flush();
    this.pruneMeta();

    // Filter on the sidebar: also applies to the feed.
    const hidden = this.ctx.prefs.hiddenAccounts;
    const filtering = hidden.length > 0;
    const { rows, latest, unseen: newCount } = this.ledger.view(hidden);
    setHidden(this.empty, rows.length > 0 || (!open && officeIsEmpty(this.ctx)));
    setText(
      this.empty,
      filtering && this.ledger.hasCommitted ? tr("No events from the selected accounts.") : tr("Check this feed for what the agents are doing."),
    );
    this.head.update({
      heldCount: open && this.viewport.held ? newCount : 0,
      replayAvailable: !this.ctx.visit && open && !access().remote && isLoopbackHostname(location.hostname) &&
        !this.ctx.store.mock && !this.ctx.store.replaying,
      mutedAccounts: hidden.map(id => this.ctx.account(id)?.name ?? id),
      latest: latest ? `${latest.agentName}: ${latest.activity.icon} ${feedText(latest)}` : '',
    });
    this.setExpanded(open);

    // Accounts may have changed cor/nome (or filter changed): update the visible lines.
    if (open) this.rows.sync(rows);
  }

  /** Event account: the item itself (new server) or the agent's, if it has already appeared. */
  private accountOf(f: FeedItem): string | undefined {
    return f.account ?? this.meta.get(f.agentId)?.account ?? this.ctx.agent(f.agentId)?.account;
  }

  private appendPending(fresh: FeedItem[]): void {
    this.ledger.append(fresh);
    this.pruneMeta();
  }

  /** Forget who left the office and there's no other event in store. */
  private pruneMeta(): void {
    const needed = this.ledger.rememberAgents(this.ctx.store.snapshot?.agents.map(agent => agent.id) ?? []);
    for (const id of this.meta.keys()) if (!needed.has(id)) this.meta.delete(id);
  }

  private flush(): void {
    this.ledger.commit();
    this.pruneMeta();
    this.rows.sync(this.ledger.view(this.ctx.prefs.hiddenAccounts).rows);
    const scroller = this.list.parentElement!;
    requestAnimationFrame(() => {
      scroller.scrollTop = scroller.scrollHeight;
    });
  }

  private resume(): void {
    this.viewport.followTail();
    this.flush();
    this.ctx.invalidate();
  }

  private metaFromStore(id: string): FeedAgentMeta | undefined {
    const a = this.ctx.agent(id);
    if (!a) return undefined;
    const m = { seed: a.appearanceSeed ?? a.seed, look: a.look, kind: a.kind, account: a.account, parts: a.parts };
    this.meta.set(id, m);
    return m;
  }
}
