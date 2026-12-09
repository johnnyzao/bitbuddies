import { tr } from '../../../shared/i18n';
import type { DeliveryInfo } from '../../../shared/types';
import { access, onAccessChange } from '../net/access';
import type { OfficeSurfaceWorld } from '../world';
import type { UiComponent, UiContext } from './context';
import { DELIVERIES_URL, parseDeliveries } from './delivery-feed';
import { h, iconButton, setHidden, setText } from './dom';
import { feedText } from './feed';
import { formatClock, formatDateTime, formatInt } from './format';
import { ICONS } from './icons';
import { mountOfficeSurface } from './office-surface-launch';
import { focusPermission, isQuestionRequest } from './permission';
import { PopupShell } from './popup-shell';
import type { ProjectGoals } from './project-goals';
import { safeLocalStorage } from './prefs';
import { HandoffConsultations, handoffDecisions, handoffProjects, type HandoffDecision, type HandoffRow } from './shift-handoff-model';
import './shift-handoff.css';

const action = (label: string, run: () => void) => h('button', { type: 'button', text: label, class: 'ui-btn', on: { click: run } });
const heading = (level: 'h2' | 'h3', text: string) => h(level, { text });

export class ShiftHandoff implements UiComponent {
  readonly el: HTMLDialogElement;
  readonly button: HTMLButtonElement;
  private readonly deskButton: HTMLButtonElement;
  private readonly badge = h('span', { class: 'ui-handoff-desk__count', hidden: true, attrs: { 'aria-hidden': 'true' } });
  private readonly title = h('h2', { text: tr('Shift handoff'), attrs: { id: 'ui-shift-handoff-title' } });
  private readonly period = h('p', { class: 'ui-handoff__period' });
  private readonly status = h('p', { class: 'ui-handoff__status', role: 'status' });
  private readonly retry = action(tr('Try again'), () => void this.load());
  private readonly decisions = h('div', { class: 'ui-handoff__rows' });
  private readonly goalsPanel = h('section', { class: 'ui-goal-handoff', hidden: true });
  private readonly projects = h('div', { class: 'ui-handoff__projects' });
  private readonly shell: PopupShell;
  private readonly consultations: HandoffConsultations;
  private request?: AbortController;
  private deskVisible = false;
  private decisionSignature = '';

  constructor(private readonly ctx: UiContext, surface: OfficeSurfaceWorld, private readonly openDelivery: (delivery: DeliveryInfo) => void, private readonly goals: ProjectGoals) {
    this.consultations = new HandoffConsultations(ctx.store.mock ? null : safeLocalStorage());
    const handleOpen = () => this.open();
    this.button = iconButton(ICONS.feed, tr('Shift handoff'), handleOpen);
    this.deskButton = iconButton(ICONS.feed, tr('Shift handoff'), handleOpen, 'ui-handoff-desk');
    this.deskButton.hidden = true;
    this.deskButton.append(this.badge);
    for (const button of [this.button, this.deskButton]) {
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'ui-shift-handoff');
    }
    mountOfficeSurface(ctx.root, this.deskButton);
    surface.onPosition(bounds => {
      this.deskVisible = !!bounds;
      if (bounds) {
        this.deskButton.style.left = `${Math.round(bounds.x + bounds.w / 2)}px`;
        this.deskButton.style.top = `${Math.round(bounds.y)}px`;
      }
      setHidden(this.deskButton, !this.available() || !this.deskVisible || this.el?.open === true);
    });

    this.el = h('dialog', { class: 'ui-dialog ui-handoff', attrs: { id: 'ui-shift-handoff', 'aria-labelledby': this.title.id } },
      h('header', { class: 'ui-dialog__head' }, h('div', {}, h('p', { class: 'ui-handoff__reception', text: tr('Reception') }), this.title),
        iconButton(ICONS.close, tr('Close'), () => this.shell.close(), 'ui-icon-btn--sm')),
      h('div', { class: 'ui-handoff__body' }, this.period,
        h('section', { class: 'ui-handoff__section' }, heading('h3', tr('Needs you')), this.decisions),
        this.goalsPanel,
        h('section', { class: 'ui-handoff__section' }, heading('h3', tr('Summary by project')), this.status, this.retry, this.projects)),
      h('footer', { class: 'ui-handoff__footer', text: tr('A completed turn or a delivery does not confirm that the work was validated.') }));
    this.shell = new PopupShell(this.el, () => this.shell.close());
    this.el.addEventListener('close', () => {
      this.request?.abort();
      if (this.el.open) return;
      this.projects.replaceChildren();
      this.decisions.replaceChildren();
      this.decisionSignature = '';
      this.render();
    });
    onAccessChange(() => this.render());
  }

  private available(): boolean {
    const { store } = this.ctx;
    return !store.replaying && (store.mock || access().local || access().owner === true);
  }

  private current(): boolean {
    const { store } = this.ctx;
    return this.available() && !!store.liveSnapshot && (store.mock || store.connection === 'open');
  }

  render(): void {
    const available = this.available();
    setHidden(this.button, !available);
    setHidden(this.deskButton, !available || !this.deskVisible || this.el.open);
    if (!available && this.el.open) this.shell.close(true);
    const pending = this.current() ? handoffDecisions(this.ctx.store.liveSnapshot!.agents, this.ctx.now(), this.ctx.prefs.hiddenAccounts) : [];
    setHidden(this.badge, pending.length === 0);
    setText(this.badge, formatInt(pending.length));
    if (!this.el.open || !available) return;
    this.goals.handoff(this.goalsPanel, () => this.shell.close(true));
    const signature = JSON.stringify([this.current(), pending.map(({ agent, route }) => [agent.id, agent.roomId, agent.name, route, agent.statusSince, agent.waitingFor, agent.permission?.id, agent.permission?.text])]);
    if (signature === this.decisionSignature) return;
    this.decisionSignature = signature;
    this.decisions.replaceChildren(...(pending.length ? pending.map(item => this.decisionRow(item)) : [this.message(this.current()
      ? tr('No pending decisions.') : tr('Reconnect to see which decisions are still open.'))]));
  }

  private open(): void {
    if (!this.available() || this.el.open) return;
    this.shell.show();
    this.el.querySelector('button')?.focus();
    this.render();
    void this.load();
  }

  private async load(): Promise<void> {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    const { store } = this.ctx;
    const hidden = [...this.ctx.prefs.hiddenAccounts];
    const canReadDeliveries = !store.mock && access().terminal && store.liveSnapshot?.meta.terminal;
    this.period.textContent = '';
    this.projects.replaceChildren();
    this.retry.hidden = true;
    setText(this.status, tr('Loading the shift handoff…'));
    try {
      if (!this.current()) throw new Error('Office not connected');
      let deliveries: DeliveryInfo[] = [];
      if (canReadDeliveries) {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]);
        const response = await fetch(DELIVERIES_URL, { credentials: 'same-origin', cache: 'no-store', signal });
        if (!response.ok) throw new Error(String(response.status));
        deliveries = parseDeliveries(await response.json());
      }
      if (request.signal.aborted || this.request !== request || !this.el.open) return;
      if (!this.current() || (canReadDeliveries && !access().terminal)) throw new Error('Office access changed');
      const { from, to, first } = this.consultations.window(this.ctx.now(), hidden);
      const groups = handoffProjects({ snapshot: store.liveSnapshot!, feed: store.feed, deliveries, from, to, hidden });
      this.period.textContent = first ? tr('First consultation · Recent activity from the last 24 hours')
        : tr('Since your last consultation · {0}', [formatDateTime(from)]);
      this.status.textContent = groups.length ? '' : tr('No new activity in the available records.');
      this.projects.replaceChildren(...groups.map((group, index) => h('details', { class: 'ui-handoff__project', attrs: { open: index === 0 } },
        h('summary', {}, h('strong', { text: group.name || tr('No project') }),
          h('span', { text: formatInt(group.rows.length), attrs: { 'aria-hidden': 'true' } })),
        h('div', { class: 'ui-handoff__rows' }, ...group.rows.map(row => this.activityRow(row))))));
      this.consultations.consult(to, hidden);
    } catch {
      if (request.signal.aborted || this.request !== request || !this.el.open) return;
      this.status.textContent = tr('Could not load the shift handoff. Your last consultation has not changed.');
      this.retry.hidden = false;
    }
  }

  private message(text: string): HTMLElement { return h('p', { class: 'ui-handoff__muted', text }); }

  private decisionRow({ agent, route }: HandoffDecision): HTMLElement {
    const permission = route === 'request' ? agent.permission : undefined;
    const question = isQuestionRequest(permission);
    const title = permission ? question ? tr('Question for you') : tr('Permission request') : tr('Needs you');
    const room = this.ctx.store.room(agent.roomId)?.name;
    const description = question ? permission?.questions?.[0]?.question : permission?.text ?? agent.waitingFor;
    return this.row([room, agent.name, title].filter(Boolean).join(' · '), description ?? '', undefined, action(
      route === 'request' ? tr('Open request') : tr('Go to session'), () => this.followDecision(agent.id, permission?.id)));
  }

  private followDecision(id: string, requestId?: string): void {
    if (!this.current()) return;
    const found = handoffDecisions(this.ctx.store.liveSnapshot!.agents, this.ctx.now(), this.ctx.prefs.hiddenAccounts).find(item => item.agent.id === id);
    if (!found || (requestId && (found.route !== 'request' || found.agent.permission?.id !== requestId))) {
      this.render();
      this.ctx.announce(tr('This request is no longer open.'));
      return;
    }
    this.shell.close(true);
    if (found.route === 'request') focusPermission(this.ctx, id);
    else this.ctx.select({ type: 'agent', id }, { focus: true });
  }

  private activityRow(row: HandoffRow): HTMLElement {
    if (row.kind === 'delivery') {
      const delivery = row.delivery;
      return this.row(delivery.headline, delivery.summary || delivery.agentName || '', row.at, action(tr('Open delivery'), () => {
        if (!this.current() || !access().terminal) return;
        this.shell.close(true);
        this.openDelivery(delivery);
      }));
    }
    const { event } = row;
    const description = event.activity.kind === 'done' ? tr('Turn completed') : feedText(event);
    const open = this.ctx.agent(event.agentId) ? action(tr('Go to session'), () => {
      if (!this.current() || !this.ctx.agent(event.agentId)) return;
      this.shell.close(true);
      this.ctx.select({ type: 'agent', id: event.agentId }, { focus: true });
    }) : undefined;
    return this.row(`${event.agentName} · ${description}`, '', row.at, open);
  }

  private row(title: string, text: string, at?: number, open?: HTMLButtonElement): HTMLElement {
    const time = at !== undefined ? h('time', { text: formatClock(at), attrs: { datetime: new Date(at).toISOString(), title: formatDateTime(at) } }) : undefined;
    return h('article', { class: 'ui-handoff__row' }, h('div', {}, h('strong', { text: title }),
      text && this.message(text), time), open);
  }
}
