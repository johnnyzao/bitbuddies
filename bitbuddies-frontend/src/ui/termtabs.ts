import type { AgentInfo } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { moveAgent, orderAgents } from './dock-order';
import type { UiContext } from './context';
import { h, KeyedList, setAttr, setHidden, setText, setTitle } from './dom';
import { activityFallback } from './model';
import { ptyControllable, stopAgent } from './ptyapi';
import { TerminalConfirmation } from './terminal-confirmation';
import { createStatusDot, updateStatusDot } from './widgets';

function makeTab(id: string) {
  const status = createStatusDot();
  const name = h('span', { class: 'ui-ttab__name' });
  const activity = h('span', { class: 'ui-ttab__doing' });
  const interactive = h('span', { class: 'ui-ttab__live', text: '›_' });
  const end = h('span', { class: 'ui-ttab__close', role: 'button', attrs: { 'aria-label': tr("End this session") } });
  // Keep the tab as the focus target. Delete invokes the same control as the end glyph.
  const button = h('button', { role: 'tab', class: 'ui-ttab', type: 'button', attrs: { draggable: 'true' } },
    status, name, activity, interactive, end);
  button.dataset.id = id;
  return { button, status, name, activity, interactive, end };
}

const idOf = (agent: AgentInfo) => agent.id;
const sessionOf = (agent: AgentInfo) => agent.sessionId;

export class TermTabs {
  readonly el = h('div', {
    class: 'ui-ttabs', role: 'tablist', hidden: true, attrs: { 'aria-label': tr("Project agents (drag to reorder)") },
  });
  private readonly rows = new WeakMap<HTMLElement, ReturnType<typeof makeTab>>();
  private readonly list: KeyedList<AgentInfo>;
  private readonly confirmation: TerminalConfirmation<string>;
  private room?: string;
  private selected: string | null = null;
  private peers: AgentInfo[] = [];
  private dragged?: HTMLButtonElement;
  private drop?: { tab: HTMLButtonElement; after: boolean };

  constructor(private readonly ctx: UiContext) {
    this.confirmation = new TerminalConfirmation(3000, () => ctx.invalidate());
    this.list = new KeyedList(this.el, {
      key: idOf,
      animate: false,
      create: agent => {
        const tab = makeTab(agent.id);
        this.rows.set(tab.button, tab);
        return tab.button;
      },
      update: (element, agent) => this.paint(this.rows.get(element)!, agent),
    });
    this.el.addEventListener('click', event => {
      const button = this.tabAt(event.target);
      if (!button) return;
      const id = button.dataset.id!;
      if (this.rows.get(button)?.end.contains(event.target as Node)) {
        event.stopPropagation();
        void this.endSession(id);
      } else if (id !== this.selected) ctx.terminals?.open(id);
    });
    this.el.addEventListener('pointerdown', event => {
      if ((event.target as Element).closest('.ui-ttab__close')) event.stopPropagation();
    });
    this.el.addEventListener('keydown', event => {
      const tab = this.tabAt(event.target);
      if (tab && event.key === 'Delete') {
        event.preventDefault();
        void this.endSession(tab.dataset.id!);
      }
    });
    this.el.addEventListener('dragstart', this.onDragStart);
    this.el.addEventListener('dragover', this.onDragOver);
    this.el.addEventListener('dragleave', this.onDragLeave);
    this.el.addEventListener('drop', this.onDrop);
    this.el.addEventListener('dragend', () => this.endDrag());
  }

  render(agentId: string | null): void {
    this.selected = agentId;
    const room = agentId === null ? undefined : this.ctx.agent(agentId)?.roomId;
    if (room !== this.room) {
      this.confirmation.reset();
      this.endDrag();
    }
    this.room = room;
    const agents = room === undefined ? [] : (this.ctx.store.snapshot?.agents ?? []).filter(agent =>
      agent.roomId === room && agent.kind === 'main' && agent.status !== 'offline' && !agent.id.startsWith('demo:'));
    agents.sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));
    this.peers = room === undefined ? [] : orderAgents(room, agents, sessionOf);
    const show = this.peers.length > 1;
    this.list.sync(show ? this.peers : []);
    setHidden(this.el, !show);
  }

  private paint(tab: ReturnType<typeof makeTab>, agent: AgentInfo): void {
    const active = this.selected === agent.id;
    const live = !!this.ctx.terminals?.interactive(agent.id);
    const armed = this.confirmation.isArmed(agent.id);
    const activeWork = agent.status === 'working' || agent.status === 'waiting';
    const detail = activeWork ? agent.activity?.text ?? activityFallback(agent) : agent.title ?? '';
    const title = [agent.name, agent.title].filter(Boolean).join(' · ');
    const activityLine = detail && detail !== agent.title ? '\n' + detail : '';
    setTitle(tab.button, title + activityLine + (live ? tr(" (interactive)") : ''));
    setAttr(tab.button, 'aria-selected', String(active));
    tab.button.classList.toggle('is-on', active);
    updateStatusDot(tab.status, agent.status);
    setText(tab.name, agent.name);
    setText(tab.activity, detail);
    setHidden(tab.activity, !detail);
    setHidden(tab.interactive, !live);
    setHidden(tab.end, !this.ctx.terminals?.interactiveEnabled || !ptyControllable(agent));
    setText(tab.end, armed ? tr("end?") : '×');
    setTitle(tab.end, armed ? tr("Confirm to close the session. Its conversation stays in history.") : tr("End this session"));
    tab.end.classList.toggle('is-confirm', armed);
  }

  private async endSession(id: string): Promise<void> {
    const agent = this.ctx.agent(id);
    if (!this.ctx.terminals?.interactiveEnabled || !ptyControllable(agent) || !this.confirmation.accept(id)) return;
    const request = stopAgent(id);
    if (id === this.selected) {
      const index = this.peers.findIndex(peer => peer.id === id);
      const replacement = this.peers[index + 1] ?? this.peers[index - 1];
      if (replacement) this.ctx.terminals.open(replacement.id);
    }
    this.ctx.invalidate();
    try {
      await request;
      this.ctx.announce(tr("{0}: session ended.", [agent?.name ?? tr("Session")]));
    } catch (error) {
      this.ctx.announce(tr("Couldn't end it: {0}", [error instanceof Error ? error.message : String(error)]));
    } finally {
      this.ctx.invalidate();
    }
  }

  private tabAt(target: EventTarget | null): HTMLButtonElement | undefined {
    const tab = target instanceof Element ? target.closest<HTMLButtonElement>('.ui-ttab') : null;
    return tab && this.rows.has(tab) ? tab : undefined;
  }

  private onDragStart = (event: DragEvent) => {
    const tab = this.tabAt(event.target);
    if (!tab) return;
    this.endDrag();
    this.dragged = tab;
    tab.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', tab.dataset.id!);
    }
  };

  private onDragOver = (event: DragEvent) => {
    const tab = this.tabAt(event.target);
    if (!this.dragged || !tab || this.dragged === tab) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const after = this.rightHalf(tab, event.clientX);
    if (this.drop?.tab === tab && this.drop.after === after) return;
    this.clearDrop();
    this.drop = { tab, after };
    tab.classList.add(after ? 'is-drop-after' : 'is-drop-before');
  };

  private onDragLeave = (event: DragEvent) => {
    if (this.drop?.tab === this.tabAt(event.target) && this.drop?.tab !== this.tabAt(event.relatedTarget)) this.clearDrop();
  };

  private onDrop = (event: DragEvent) => {
    const source = this.dragged;
    const target = this.tabAt(event.target);
    if (!source || !target || this.room === undefined) return;
    event.preventDefault();
    this.endDrag();
    if (source !== target && moveAgent(this.room, this.peers, idOf, sessionOf,
      source.dataset.id!, target.dataset.id!, this.rightHalf(target, event.clientX))) this.ctx.invalidate();
  };

  private rightHalf(tab: HTMLElement, x: number): boolean {
    const { left, right } = tab.getBoundingClientRect();
    return 2 * x > left + right;
  }

  private clearDrop(): void {
    this.drop?.tab.classList.remove('is-drop-before', 'is-drop-after');
    this.drop = undefined;
  }

  private endDrag(): void {
    this.clearDrop();
    this.dragged?.classList.remove('is-dragging');
    this.dragged = undefined;
  }
}
