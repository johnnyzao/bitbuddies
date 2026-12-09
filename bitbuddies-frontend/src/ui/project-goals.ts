import { tr } from '../../../shared/i18n';
import type { AgentInfo, DeliveryInfo, RoomInfo } from '../../../shared/types';
import { access } from '../net/access';
import type { UiComponent, UiContext } from './context';
import { DELIVERIES_URL, parseDeliveries } from './delivery-feed';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { formatDateTime, formatInt } from './format';
import { ICONS } from './icons';
import { PopupShell } from './popup-shell';
import { safeLocalStorage } from './prefs';
import { goalCheckState, goalProjectKey, readProjectGoals, type GoalSource, type ProjectGoal } from './project-goal-model';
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
    const signature = JSON.stringify([path, agent.account, this.change, this.connected(), this.ctx.prefs.hiddenAccounts]);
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

  handoff(container: HTMLElement, leave: () => void): void {
    const visible = this.available() ? [...this.items.values()].filter(goal => this.allowed(goal.account)) : [];
    const signature = JSON.stringify([this.change, this.connected(), this.ctx.prefs.hiddenAccounts, visible.map(goal => goal.path)]);
    if (this.signatures.get(container) === signature) return;
    this.signatures.set(container, signature);
    setHidden(container, !visible.length);
    if (visible.length) container.replaceChildren(h('h3', { text: tr('What remains') }), ...visible.map(goal => this.card(goal, leave)));
    else container.replaceChildren();
  }

  private card(goal: ProjectGoal, leave?: () => void): HTMLElement {
    const hidden = this.unavailableSources(goal);
    const checked = goal.checks.filter(check => goalCheckState(goal, check, hidden) === 'passed').length;
    const target: Target = { name: goal.room, path: goal.path, account: goal.account };
    const edit = action(tr('Edit goal'), () => { if (!this.connected()) return; leave?.(); this.edit(target); });
    edit.disabled = !this.connected();
    return h('article', { class: 'ui-goal-card' }, h('header', {}, h('div', {},
      h('p', { class: 'ui-goal-card__detail', text: `${goal.room} · ${tr('Revision {0}', [goal.revision])}` }), h('strong', { text: goal.title })), edit),
    h('progress', { attrs: { value: checked, max: goal.checks.length, 'aria-label': tr('Verified checks') } }),
    h('p', { text: tr('{0} of {1} verified', [formatInt(checked), formatInt(goal.checks.length)]) }),
    goal.recommendation && this.allowed(goal.recommendation.account) ? this.link(goal.recommendation, tr('Open recommendation'), leave) : null,
    h('ul', {}, ...goal.checks.map((check, index) => {
      const status = goalCheckState(goal, check, hidden);
      const label = { pending: tr('Unconfirmed'), different: tr('Different revision'), passed: tr('Verified'), failed: tr('Failed') }[status];
      const record = action(tr('Record result'), () => { if (!this.connected()) return; leave?.(); this.edit(target, index); });
      record.disabled = !this.connected();
      return h('li', { attrs: { 'data-result': status } }, h('div', {}, h('strong', { text: check.label }), h('span', { class: 'ui-goal-card__state', text: label })),
        h('div', { class: 'ui-goal-card__actions' }, check.result && this.allowed(check.result.account) ? this.link(check.result, tr('Open result'), leave) : null, record));
    })));
  }

  private unavailableSources(goal: ProjectGoal): string[] {
    return goal.checks.flatMap(check => check.result && !this.allowed(check.result.account) ? [check.result.account] : []);
  }

  private link(source: GoalSource, label: string, leave?: () => void): HTMLButtonElement {
    const button = action(label, () => {
      if (!this.connected() || !this.allowed(source.account)) return;
      leave?.(); void this.openDelivery(source.id).then(found => {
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
    const revision = input(check ? check.result?.revision ?? '' : goal?.revision ?? '', 140);
    const labels = h('textarea', { attrs: { rows: 4, maxlength: 2200, required: true } });
    labels.value = goal?.checks.map(item => item.label).join('\n') ?? '';
    const outcome = h('select', { attrs: { required: true } }, h('option', { text: tr('Choose an outcome'), attrs: { value: '' } }),
      h('option', { text: tr('Verified'), attrs: { value: 'passed' } }), h('option', { text: tr('Failed'), attrs: { value: 'failed' } }));
    if (check?.result) outcome.value = check.result.outcome;
    const save = h('button', { type: 'submit', class: 'ui-btn', text: check ? tr('Save result') : tr('Save goal') });
    const form = h('form', { class: 'ui-goal-editor__form' }, check ? h('strong', { text: check.label }) : field(tr('Project goal'), name),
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
      if (check && goal && selected && this.allowed(selected.account) && version) {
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
        label: [delivery.provider === 'claude' ? 'Claude Code' : delivery.provider === 'codex' ? 'Codex' : delivery.agentName,
          delivery.headline, formatDateTime(delivery.finishedAt)].filter(Boolean).join(' · ') });
      if (!records.size) setText(error, tr('No deliveries from this project are available yet.'));
    }).catch(() => {
      if (!request.signal.aborted && this.request === request && this.el.open) setText(error, tr('Could not load the project deliveries.'));
    });
  }

  private async sources(target: Target, signal: AbortSignal): Promise<DeliveryInfo[]> {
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
    try { this.storage?.setItem(KEY, JSON.stringify([...this.items.values()])); }
    catch { this.ctx.announce(tr('The goal is saved for this browser session only.')); }
    this.change++;
    this.shell.close();
    this.ctx.invalidate();
  }
}
