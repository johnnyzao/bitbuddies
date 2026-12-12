import { tr } from '../../../shared/i18n';
import type { AgentInfo, DeliveryInfo, RoomInfo } from '../../../shared/types';
import { access } from '../net/access';
import type { UiComponent, UiContext } from './context';
import { DELIVERIES_URL, parseDeliveries } from './delivery-feed';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { formatDateTime, formatInt } from './format';
import { ICONS } from './icons';
import { providerOf, PROVIDER_NAME } from './provider';
import { PopupShell } from './popup-shell';
import { safeLocalStorage } from './prefs';
import { evidenceKey, goalProgress, projectEvidence, goalProjectKey, readProjectGoals, type GoalSource, type ProjectGoal } from './project-goal-model';
import './project-goals.css';

const KEY = 'bitbuddies.project-goals.v1';
const action = (label: string, run: () => void) => h('button', { type: 'button', text: label, class: 'ui-btn', on: { click: run } });
const input = (value: string, maxLength: number) => {
  const field = h('input', { type: 'text', attrs: { maxlength: maxLength, required: true } });
  field.value = value;
  return field;
};
const field = (label: string, control: HTMLElement) => {
  setAttr(control, 'aria-label', label);
  return h('label', {}, h('span', { text: label }), control);
};
type Audit = { state: 'loading' | 'error' | 'ready'; found?: ReturnType<typeof projectEvidence> };
type Target = Pick<RoomInfo, 'path' | 'name'> & { account: string };

export class ProjectGoals implements UiComponent {
  readonly el: HTMLDialogElement;
  private readonly storage: Storage | null;
  private readonly items = new Map<string, ProjectGoal>();
  private readonly title = h('h2', { text: tr('What remains'), attrs: { id: 'ui-goal-editor-title' } });
  private readonly body = h('div', { class: 'ui-goal-editor__body' });
  private readonly shell: PopupShell;
  private request?: AbortController;
  private editing?: Target;
  private change = 0;
  private readonly audits = new Map<ProjectGoal, Audit>();
  private readonly signatures = new WeakMap<HTMLElement, string>();

  constructor(private readonly ctx: UiContext, private readonly openDelivery: (id: string) => Promise<boolean>) {
    this.storage = ctx.store.mock ? null : safeLocalStorage();
    try { for (const goal of readProjectGoals(JSON.parse(this.storage?.getItem(KEY) ?? '[]'))) this.items.set(goal.path, goal); }
    catch { /* An empty goal list remains available. */ }
    this.el = h('dialog', { class: 'ui-dialog ui-goal-editor', attrs: { 'aria-labelledby': this.title.id } },
      h('header', { class: 'ui-dialog__head' }, this.title, iconButton(ICONS.close, tr('Close'), () => this.shell.close(), 'ui-icon-btn--sm')),
      this.body);
    this.shell = new PopupShell(this.el, () => this.shell.close());
    this.el.addEventListener('close', () => { if (!this.el.open) { this.request?.abort(); this.editing = undefined; this.body.replaceChildren(); } });
  }

  private available(): boolean { return !this.ctx.store.replaying && (this.ctx.store.mock || ((access().local || access().owner === true) && access().terminal)); }
  private connected(): boolean { return this.available() && (this.ctx.store.mock || this.ctx.store.connection === 'open'); }
  private allowed(account: string): boolean {
    return !!account && !this.ctx.prefs.hiddenAccounts.includes(account) && (this.ctx.store.mock || !!this.ctx.account(account));
  }

  render(): void {
    if (!this.connected() && this.audits.size) { this.audits.clear(); this.change++; }
    if (this.el.open && (!this.connected() || (this.editing && !this.allowed(this.editing.account)))) this.shell.close(true);
  }

  agent(container: HTMLElement, agent: AgentInfo, room: RoomInfo | undefined): void {
    const active = this.available() && !!room?.path && this.allowed(agent.account) && agent.kind === 'main';
    if (!active || !room) { setHidden(container, true); return; }
    const path = goalProjectKey(room.path);
    const goal = this.items.get(path);
    const visible = goal && this.allowed(goal.account) ? goal : undefined;
    setHidden(container, !!goal && !visible);
    if (goal && !visible) return;
    const signature = JSON.stringify([path, agent.account, this.change, this.connected(), this.ctx.prefs.hiddenAccounts,
      visible && this.unavailableSources(visible), visible?.recommendation && this.allowed(visible.recommendation.account)]);
    if (this.signatures.get(container) === signature) return;
    this.signatures.set(container, signature);
    const target = { path, name: room.name, account: visible?.account ?? agent.account };
    if (visible) container.replaceChildren(this.card(visible));
    else {
      const create = action(tr('Add project goal'), () => this.edit(target));
      create.disabled = !this.connected();
      container.replaceChildren(h('h3', { text: tr('What remains') }), create);
    }
  }

  private card(goal: ProjectGoal): HTMLElement {
    const hidden = this.unavailableSources(goal);
    const audit = this.audits.get(goal);
    const { items, verified: checked } = goalProgress(goal, hidden, audit?.found);
    const recommendation = goal.recommendation && this.allowed(goal.recommendation.account) ? goal.recommendation : undefined;
    const verify = action(tr('Check linked deliveries'), () => void this.verify(goal));
    verify.disabled = !this.connected() || audit?.state === 'loading';
    const linked = recommendation || items.some(row => row.status !== 'pending');
    const target: Target = { name: goal.room, path: goal.path, account: goal.account };
    const edit = action(tr('Edit goal'), () => { if (this.connected()) this.edit(target); });
    edit.disabled = !this.connected();
    return h('article', { class: 'ui-goal-card' }, h('header', {}, h('div', {},
      h('p', { class: 'ui-goal-card__detail', text: `${goal.room} · ${tr('Revision {0}', [goal.revision])}` }), h('strong', { text: goal.title })), edit),
    h('progress', { attrs: { value: checked, max: goal.checks.length, 'aria-label': tr('Verified checks') } }),
    h('p', { text: tr('{0} of {1} verified', [formatInt(checked), formatInt(goal.checks.length)]) }),
    linked ? verify : null,
    linked && audit ? h('p', { class: 'ui-goal-card__detail', role: 'status', text: audit.state === 'loading'
      ? tr('Checking deliveries…') : audit.state === 'error' ? tr('Could not load the project deliveries.')
      : tr('Links checked against recent deliveries. Test outcomes are recorded manually.') }) : null,
    recommendation ? h('p', { class: 'ui-goal-card__detail', text: recommendation.label }) : null,
    recommendation && audit?.found && !audit.found.has(evidenceKey(recommendation))
      ? h('p', { text: tr('Delivery not found in this project') })
      : recommendation ? h('div', { class: 'ui-goal-card__actions' }, this.link(recommendation, tr('Open recommendation')),
        this.sessionLink(goal, recommendation)) : null,
    h('ul', {}, ...items.map(({ check, index, status, missing }) => {
      const label = { pending: tr('Unconfirmed'), different: tr('Different revision'), passed: tr('Verified'), failed: tr('Failed') }[status];
      const record = action(tr('Record result'), () => { if (this.connected()) this.edit(target, index); });
      record.disabled = !this.connected();
      return h('li', { attrs: { 'data-result': missing ? 'pending' : status } }, h('div', {}, h('strong', { text: check.label }), h('span', { class: 'ui-goal-card__state', text: missing ? tr('Delivery not found in this project') : label })),
        check.result && status !== 'pending' ? h('p', { class: 'ui-goal-card__detail',
          text: [tr('Tested revision'), check.result.revision, check.result.label].join(' · ') }) : null,
        h('div', { class: 'ui-goal-card__actions' }, check.result && !missing && this.allowed(check.result.account) ? this.link(check.result, tr('Open result')) : null,
          check.result && status !== 'pending' ? this.sessionLink(goal, check.result) : null, record));
    })));
  }

  private async verify(goal: ProjectGoal) {
    if (!this.connected() || !this.allowed(goal.account) || this.items.get(goal.path) !== goal) return;
    const prior = this.audits.get(goal);
    if (prior?.state === 'loading') return;
    const audit: Audit = { state: 'loading', found: prior?.found };
    this.audits.set(goal, audit);
    this.change++;
    this.ctx.invalidate();
    try {
      const rows = await this.sources({ path: goal.path, account: goal.account, name: goal.room }, this.ctx.signal);
      if (this.audits.get(goal) !== audit || !this.connected() || !this.allowed(goal.account)) return;
      audit.found = projectEvidence(goal, rows, this.ctx.prefs.hiddenAccounts);
      audit.state = 'ready';
    } catch { audit.state = 'error'; }
    finally {
      if (this.audits.get(goal) === audit) {
        if (audit.state === 'loading') this.audits.delete(goal);
        this.change++;
        this.ctx.invalidate();
      }
    }
  }

  private sessionLink(goal: ProjectGoal, source: GoalSource) {
    const row = this.audits.get(goal)?.found?.get(evidenceKey(source));
    if (!row) return null;
    return action(tr('Open source chat'), () => {
      if (!this.connected() || !this.allowed(goal.account) || !this.allowed(source.account)) return;
      const matches = this.ctx.store.liveSnapshot?.agents.filter(agent =>
        agent.kind === 'main' && agent.status !== 'offline' && agent.account === source.account &&
        agent.sessionId === row.sessionId && providerOf(agent) === providerOf(row) && !agent.projectInferred &&
        goalProjectKey(this.ctx.store.room(agent.roomId)?.path ?? '') === goal.path);
      if (matches?.length === 1) this.ctx.terminals?.open(matches[0].id);
      else this.ctx.announce(tr('This session is unavailable. Open the linked delivery instead.'));
    });
  }

  private unavailableSources(goal: ProjectGoal): string[] {
    return goal.checks.flatMap(check => check.result && !this.allowed(check.result.account) ? [check.result.account] : []);
  }

  private link(source: GoalSource, label: string): HTMLButtonElement {
    const button = action(label, () => {
      if (!this.connected() || !this.allowed(source.account)) return;
      void this.openDelivery(source.id).then(found => {
        if (!found) this.ctx.announce(tr('This delivery is no longer available.'));
      }).catch(() => this.ctx.announce(tr('This delivery is no longer available.')));
    });
    button.title = source.label;
    button.disabled = !this.connected();
    return button;
  }

  private edit(target: Target, index?: number): void {
    if (!this.connected() || !this.allowed(target.account)) return;
    this.request?.abort();
    const goal = this.items.get(target.path);
    if (goal && !this.allowed(goal.account)) return;
    this.editing = target;
    const check = index === undefined ? undefined : goal?.checks[index];
    this.title.textContent = check ? tr('Record result') : tr('What remains');
    const error = h('p', { role: 'status', class: 'ui-goal-card__detail' });
    const select = h('select');
    const source = check?.result ?? (!check ? goal?.recommendation : undefined);
    const records = new Map<string, GoalSource>();
    const addSource = (item: GoalSource) => {
      if (records.has(item.id)) return;
      records.set(item.id, item); select.append(h('option', { text: item.label, attrs: { value: item.id } }));
    };
    select.append(h('option', { text: tr('Choose a project delivery'), attrs: { value: '' } }));
    if (source && this.allowed(source.account)) { addSource(source); select.value = source.id; }
    select.required = !!check;
    const name = input(goal?.title ?? '', 180);
    const revision = input(check ? source && this.allowed(source.account) ? check.result?.revision ?? '' : '' : goal?.revision ?? '', 140);
    const labels = h('textarea', { attrs: { rows: 4, maxlength: 2200, required: true } });
    labels.value = goal?.checks.map(item => item.label).join('\n') ?? '';
    const outcome = h('select', { attrs: { required: true } }, h('option', { text: tr('Choose an outcome'), attrs: { value: '' } }),
      h('option', { text: tr('Verified'), attrs: { value: 'passed' } }), h('option', { text: tr('Failed'), attrs: { value: 'failed' } }));
    if (check?.result && this.allowed(check.result.account)) outcome.value = check.result.outcome;
    if (check) {
      let lastDelivery = select.value;
      select.addEventListener('change', () => {
        if (lastDelivery && lastDelivery !== select.value) { outcome.value = ''; revision.value = ''; }
        lastDelivery = select.value;
      });
    }
    const save = h('button', { type: 'submit', class: 'ui-btn', text: check ? tr('Save result') : tr('Save goal') });
    const form = h('form', { class: 'ui-goal-editor__form' }, check && goal ? h('strong', { text: check.label + ' · ' + tr('Target revision') + ' ' + goal.revision }) : field(tr('Project goal'), name),
      field(check ? tr('Tested revision') : tr('Target revision'), revision),
      check ? field(tr('Result'), outcome) : field(tr('Checks, one per line'), labels),
      field(check ? tr('Result delivery') : tr('Recommendation delivery (optional)'), select),
      check ? h('p', { class: 'ui-goal-card__detail', text: tr('Only record a result you confirmed in the linked delivery.') }) : null,
      error, h('div', { class: 'ui-goal-card__actions' }, save,
        check?.result && goal ? action(tr('Clear result'), () => this.save({ ...goal, checks: goal.checks.map(item => item === check ? { label: item.label } : item) })) : null,
        goal && !check ? action(tr('Remove goal'), () => this.remove(target, error)) : null));
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!this.connected() || !this.allowed(target.account)) return;
      const selected = records.get(select.value);
      const version = revision.value.trim();
      if (check && goal && selected && this.allowed(selected.account) && version && ['passed', 'failed'].includes(outcome.value)) {
        this.save({ ...goal, checks: goal.checks.map(item => item === check ? { ...check, result: { ...selected, revision: version, outcome: outcome.value === 'failed' ? 'failed' : 'passed' } } : item) });
      } else if (!check) {
        const checks = [...new Set(labels.value.split('\n').map(line => line.trim().slice(0, 180)).filter(Boolean))].slice(0, 12);
        if (!checks.length || !name.value.trim() || !version) { setText(error, tr('Enter a goal, a revision, and at least one check.')); return; }
        this.save({ path: target.path, room: target.name, account: target.account, title: name.value.trim(), revision: version,
          recommendation: selected && this.allowed(selected.account) ? selected : (!selected && source && !this.allowed(source.account) ? source : undefined),
          checks: checks.map(label => goal?.checks.find(item => item.label === label) ?? { label }) });
      }
    });
    this.body.replaceChildren(form);
    this.shell.show();
    (check ? revision : name).focus();
    const request = new AbortController(); this.request = request;
    void this.sources(target, request.signal).then(deliveries => {
      if (request.signal.aborted || this.request !== request || !this.el.open || !this.connected()) return;
      for (const delivery of deliveries) addSource({ id: delivery.id, account: delivery.account,
        label: [PROVIDER_NAME[providerOf(delivery)], delivery.agentName,
          delivery.headline, formatDateTime(delivery.finishedAt)].filter(Boolean).join(' · ') });
      if (!records.size) setText(error, tr('No deliveries from this project are available yet.'));
    }).catch(() => {
      if (!request.signal.aborted && this.request === request && this.el.open) setText(error, tr('Could not load the project deliveries.'));
    });
  }

  private async sources(target: Target, signal = new AbortController().signal): Promise<DeliveryInfo[]> {
    if (this.ctx.store.mock) return [];
    const response = await fetch(DELIVERIES_URL, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) });
    if (!response.ok) throw new Error(String(response.status));
    return parseDeliveries(await response.json()).filter(delivery => this.allowed(delivery.account) && goalProjectKey(delivery.project ?? '') === target.path).slice(0, 80);
  }

  private remove(target: Target, status: HTMLElement): void {
    if (!this.connected() || !this.allowed(target.account)) return;
    if (!status.querySelector('button')) status.replaceChildren(h('span', { text: tr('Remove this goal and its recorded results?') }),
      action(tr('Remove goal'), () => { if (!this.connected() || !this.allowed(target.account)) return; this.items.delete(target.path); this.changed(); }));
  }

  private save(goal: ProjectGoal): void { if (this.connected() && this.allowed(goal.account)) { this.items.set(goal.path, goal); this.changed(); } }
  private changed(): void {
    for (const goal of this.audits.keys()) if (this.items.get(goal.path) !== goal) this.audits.delete(goal);
    try { this.storage?.setItem(KEY, JSON.stringify([...this.items.values()])); }
    catch { this.ctx.announce(tr('The goal is saved for this browser session only.')); }
    this.change++;
    this.shell.close();
    this.ctx.invalidate();
  }
}
