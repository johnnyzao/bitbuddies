// Sidebar: search, filter on account and the list of rooms -> agents -> subagents.
import type { AgentInfo } from '../../../shared/types';
import type { Selection } from '../world/api';
import type { UiComponent, OfficeViewContext } from './context';
import { DockDotCard, DockRoomList } from './dock-cards';
import { DockDrag } from './dock-drag';
import { mountDockFilters } from './dock-filters';
import { moveAgent, moveRoom } from './dock-order';
import { teamOffice, teamSeat } from './intelligence-hierarchy';
import { dockView, toggleDockAccount } from './dock-view';
import { h, iconButton, setHidden, setText } from './dom';
import { attachScrollbar } from './component-motion';
import { ICONS } from './icons';
import type { AgentNode } from './model';
import { officeIsEmpty } from './overlays';
import { updateAgentRow } from './rows';
import { tr } from '../../../shared/i18n';
import { DOT_RESIDENT_ID } from '../world/sim/office-dot';

export class Sidebar implements UiComponent {
  readonly el: HTMLElement;
  private input: HTMLInputElement;
  private readonly filters: ReturnType<typeof mountDockFilters>;
  private scroller: HTMLElement;
  private rail: ReturnType<typeof attachScrollbar>;
  private rooms: DockRoomList;
  private dot: DockDotCard;
  /** Agents from each room in the order shown (to drag and drop). */
  private shown: ReadonlyMap<string, AgentNode[]> = new Map();
  private drag = new DockDrag((source, target, after) => {
    const changed = source.kind === 'room'
      ? moveRoom(this.shownRooms, source.id, target.id, after)
      : moveAgent(source.room, this.shown.get(source.room) ?? [], node => node.agent.id, node => node.agent.sessionId,
          source.id, target.id, after);
    if (changed) this.ctx.invalidate();
  });
  private shownRooms: string[] = [];
  private empty: HTMLElement;
  private emptyText: HTMLElement;
  private clearBtn: HTMLButtonElement;
  private revealed: Selection = null;

  constructor(private ctx: OfficeViewContext) {
    this.input = h('input', {
      class: 'ui-search__input',
      type: 'search',
      attrs: { placeholder: tr("Search for an agent, project or account"), 'aria-label': tr("Search for an agent, project or account"), autocomplete: 'off', spellcheck: 'false' },
    });
    this.input.addEventListener('input', () => this.ctx.invalidate());
    this.input.addEventListener('keydown', event => this.dismissSearch(event));
    const searchIcon = h('span', { class: 'ui-search__icon', attrs: { 'aria-hidden': 'true' } });
    searchIcon.innerHTML = ICONS.search;
    const search = h('label', { class: 'ui-search bb-field' }, searchIcon, this.input, h('kbd', { class: 'ui-kbd', text: '/', title: tr("Shortcut: /") }));

    this.filters = mountDockFilters(id => {
      const hiddenAccounts = toggleDockAccount(this.ctx.prefs.hiddenAccounts, id);
      this.ctx.updatePrefs({ hiddenAccounts });
    });

    this.scroller = h('div', { class: 'ui-side__scroll', role: 'region', attrs: { id: 'dock-session-list', tabindex: 0, 'aria-label': tr("Rooms and agents") } });
    const list = h('div', { class: 'ui-rooms', role: 'list', attrs: { 'aria-label': tr("Rooms") } });
    const roomActions: ConstructorParameters<typeof DockRoomList>[1] = {
      readOnly: !!ctx.visit,
      roomSelected: id => {
        const selection = this.ctx.selection();
        return selection?.type === 'room' && selection.id === id;
      },
      openRoom: id => this.ctx.select({ type: 'room', id }, { focus: true }),
      renameRoom: (id, trigger, event) => {
        if (!this.ctx.renameRoom) return;
        event.preventDefault();
        const bounds = trigger.getBoundingClientRect();
        this.ctx.renameRoom(id, { x: bounds.left + 12, y: bounds.bottom + 4 });
      },
      dragRoom: (id, trigger) => { if (!ctx.visit) this.drag.attach(trigger, () => ({ kind: 'room', id })); },
      dragAgent: (node, current) => {
        if (ctx.visit) return;
        this.drag.attach(node, () => {
          const person = current();
          return { kind: 'agent', id: person.id, room: person.roomId };
        });
      },
      account: id => this.ctx.account(id),
      openAgent: id => this.selectAgent(id),
      paintAgent: (row, actor) => this.updateRow(row, actor),
      terminal: actor => {
        const terminal = this.ctx.terminals;
        if (!terminal?.available || actor.status === 'offline' || teamSeat(actor)?.pending) return null;
        return { open: terminal.openAgentId === actor.id, interactive: terminal.interactive(actor.id) };
      },
      toggleTerminal: (actor, button) => this.ctx.terminals?.toggle(actor.id, button),
    };
    this.dot = new DockDotCard(roomActions, () => {
      this.ctx.world.focusAgent(DOT_RESIDENT_ID);
      if (this.ctx.isNarrow()) this.ctx.togglePanel('sidebar', false);
    });
    this.scroller.append(this.dot.head, this.dot.tree, list);
    this.rooms = new DockRoomList(list, roomActions);
    const stopDot = this.ctx.world.onOfficeDotChange?.(() => this.ctx.invalidate());
    if (stopDot) this.ctx.signal?.addEventListener('abort', stopDot, { once: true });

    this.emptyText = h('p');
    this.clearBtn = h('button', {
      class: 'ui-link-btn',
      type: 'button',
      text: tr("Clear filters"),
      on: { click: () => this.resetSearch() },
    });
    this.empty = h('div', { class: 'ui-side__empty', hidden: true }, this.emptyText, this.clearBtn);
    this.scroller.append(this.empty);
    this.rail = attachScrollbar(this.scroller, tr("Rooms and agents"), ctx.signal);

    const close = iconButton(ICONS.close, tr("Close Bit Circuit"), () => ctx.togglePanel('sidebar', false), 'ui-side__close bb-press');
    this.el = h(
      'aside',
      { class: 'ui-panel ui-sidebar', attrs: { 'aria-labelledby': 'bit-circuit-title', id: 'ui-sidebar' } },
      h('div', { class: 'ui-side__head' }, h('div', { class: 'ui-side__title' }, h('h2', { text: tr("Bit Circuit"), attrs: { id: 'bit-circuit-title' } }), close), search, this.filters.el),
      this.rail.el,
    );
  }

  focusSearch(): void {
    this.input.focus();
    this.input.select();
  }

  private resetSearch(): void {
    const restoreFocus = document.activeElement === this.clearBtn;
    this.input.value = '';
    this.ctx.updatePrefs({ hiddenAccounts: [] });
    if (restoreFocus) this.input.focus({ preventScroll: true });
  }

  private dismissSearch(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    // Neither clearing nor leaving the field should dismiss a panel.
    event.stopPropagation();
    if (this.input.value === '') {
      this.input.blur();
      return;
    }
    this.input.value = '';
    this.ctx.invalidate();
  }

  render(): void {
    const dot = this.ctx.world.getOfficeDot?.() ?? null;
    const view = dockView(teamOffice(this.ctx.store.snapshot, this.ctx.intelligenceRun), this.input.value, this.ctx.prefs.hiddenAccounts,
      () => !this.ctx.isPanelOpen('sidebar') && officeIsEmpty(this.ctx), dot);
    this.shown = view.arranging;
    this.shownRooms = [...view.arranging.keys()];
    this.filters.show(view.accounts, this.ctx.prefs.hiddenAccounts);
    this.rooms.update(view.groups, this.shown);
    this.dot.update(dot?.name ?? null, view.dotNodes, dot?.appearance);
    setHidden(this.empty, view.empty === null);
    if (view.empty) {
      const { empty } = view;
      const caption = empty.kind === 'search' ? tr("No agents found for “{0}”.", [empty.query])
        : empty.kind === 'accounts' ? tr("No agents in the selected accounts.") : tr("No open sessions right now.");
      setText(this.emptyText, caption);
      setHidden(this.clearBtn, empty.kind === 'sessions');
    }
    this.revealSelection();
  }

  private revealSelection(): void {
    const selection = this.ctx.selection();
    const previous = this.revealed;
    this.revealed = selection;
    if (selection === null || (selection.type === previous?.type && selection.id === previous.id)) return;
    const trigger = selection.type === 'room'
      ? this.rooms.trigger(selection.id)
      : this.scroller.querySelector<HTMLElement>(`.ui-agent[data-id="${CSS.escape(selection.id)}"]`);
    trigger?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // -------------------------------------------------------------------------------- rooms

  private updateRow(row: HTMLElement, a: AgentInfo): void {
    const sel = this.ctx.selection();
    updateAgentRow(row, {
      actor: a,
      account: this.ctx.account(a.account),
      time: this.ctx.now(),
      office: this.ctx.store.snapshot?.agents,
      current: sel?.type === 'agent' && sel.id === a.id,
      live: !this.ctx.store.replaying,
    });
  }

  private selectAgent(id: string): void {
    const ctx = this.ctx;
    if (!ctx.agent(id) && ctx.intelligenceRun) {
      ctx.openIntelligence?.();
      return;
    }
    ctx.select({ type: 'agent', id }, { focus: true });
    const terminal = ctx.terminals;
    const open = terminal?.openAgentId;
    if (open != null && id !== open && ctx.agent(id)) terminal?.open(id);
    if (ctx.isNarrow()) ctx.togglePanel('sidebar', false);
  }
}
