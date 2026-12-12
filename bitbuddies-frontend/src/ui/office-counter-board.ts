import { tr } from '../../../shared/i18n';
import { ShellFocus, waitingTarget } from './counter-focus';
import type { OfficeViewContext } from './context';
import { h, setAttr, setHidden, setText, setTitle } from './dom';
import { formatDuration, formatInt } from './format';
import { ICONS } from './icons';
import { computeCounters, shellCounterWaits, shellLine, shellWaitingAgents, type Counters } from './model';
import { focusPermission } from './permission';
import { attentionQueue } from './attention';
import { access } from '../net/access';

type Reading = { one: string; many: string; hint?: string };
const waitingHint = () => tr('Sessions with a pending reply');
const labels: Record<keyof Counters, () => Reading> = {
  rooms: () => ({ one: tr('room'), many: tr('rooms'), hint: tr('Open rooms (one per project)') }),
  agents: () => ({ one: tr('agent'), many: tr('agents'), hint: tr('Main sessions and subagents in the current office') }),
  working: () => ({ one: tr('running'), many: tr('running'), hint: tr('Agents currently handling requests') }),
  subagents: () => ({ one: tr('subagent'), many: tr('subagents'), hint: tr('Active subagents') }),
  shells: () => ({ one: 'shell', many: 'shells' }),
  waiting: () => ({ one: tr('awaits your reply'), many: tr('await your reply'), hint: waitingHint() }),
};

function gauge(key: keyof Counters, action?: () => void, visit = false) {
  const { one, many, hint } = visit && key === 'waiting'
    ? { one: tr('Waiting'), many: tr('Waiting'), hint: tr('Waiting') }
    : labels[key]();
  const value = h('span', { class: 'ui-counter__value', text: '0' });
  const label = h('span', { class: 'ui-counter__label', text: many });
  const css = 'ui-counter ui-counter--' + key;
  const button = action ? h('button', { class: css, type: 'button', on: { click: action } }) : null;
  if (button) {
    const isTimer = key === 'shells';
    const icon = h('span', {
      class: isTimer ? 'ui-counter__icon ui-hourglass' : 'ui-counter__icon',
      attrs: { 'aria-hidden': 'true' },
    });
    icon.innerHTML = isTimer ? ICONS.hourglass : ICONS.hand;
    button.append(icon);
    if (isTimer) {
      button.hidden = true;
      button.append(h('span', { class: 'ui-counter__stack' }, value, label));
    } else {
      button.title = withoutAnswerable(hint ?? '');
      button.append(value, label);
    }
  }
  const element = button ?? h('div', { class: css, title: hint }, value, label);
  return {
    element,
    count(amount: number, cards?: number) {
      const count = formatInt(amount), name = cards === undefined ? (amount === 1 ? one : many)
        : cards === 1 ? tr('waiting · 1 card') : tr('waiting · {0} cards', [formatInt(cards)]);
      setText(value, count);
      setText(label, name);
      if (key !== 'shells') setAttr(element, 'aria-label', count + ' ' + name);
    },
  };
}

function withoutAnswerable(hint: string): string {
  return tr('{0}. Select to move to a waiting agent.', [hint]);
}

function waitingTitle(count: number): string {
  const hint = waitingHint();
  if (!count) return withoutAnswerable(hint);
  return count === 1
    ? tr('{0}. One request can be answered here. Select it or press P.', [hint])
    : tr('{0}. You can answer {1} requests here. Select to move through them or press P.', [hint, formatInt(count)]);
}

export class OfficeCounterBoard {
  private readonly cursor = new ShellFocus();
  private makeParts(visit: boolean) {
    return {
    rooms: gauge('rooms'),
    agents: gauge('agents'),
    working: gauge('working'),
    subagents: gauge('subagents'),
    shells: gauge('shells', () => this.go('shells')),
    waiting: gauge('waiting', () => this.go('waiting'), visit),
    };
  }
  private readonly parts: ReturnType<OfficeCounterBoard['makeParts']>;
  readonly el: HTMLElement;

  constructor(private readonly ctx: OfficeViewContext) {
    this.parts = this.makeParts(!!ctx.visit);
    this.el = h('div', {
      class: 'ui-counters on-call-counters', role: 'group',
      attrs: { id: 'office-summary', 'aria-label': tr('Office summary'), 'data-expanded': 'false' },
    }, ...Object.values(this.parts).map(part => part.element));
    this.el.inert = true;
  }

  refresh(): void {
    const office = this.ctx.store.snapshot;
    const agents = office?.agents ?? [];
    const clock = this.ctx.now();
    const totals = computeCounters(office, clock);
    for (const key of ['rooms', 'agents', 'working', 'subagents'] as const) {
      this.parts[key].count(totals[key]);
    }
    const { visit, store, prefs } = this.ctx;
    const live = !visit && !store.replaying && (store.mock || store.connection === 'open');
    const queue = attentionQueue(agents, clock, prefs.hiddenAccounts, live && (store.mock || access().permissions));
    const requests = queue.requests.length;
    const waiting = this.parts.waiting.element as HTMLButtonElement;
    const total = requests + queue.sessions.length;
    if (visit) this.parts.waiting.count(totals.waiting);
    else this.parts.waiting.count(total, live && total ? requests : undefined);
    waiting.disabled = !total || (!visit && !live);
    waiting.classList.toggle('is-active', !waiting.disabled);
    waiting.classList.toggle('has-answer', requests > 0);
    setTitle(waiting, visit ? withoutAnswerable(tr('Waiting'))
      : store.replaying ? tr('Return to the live office to review requests.')
      : !live ? tr('Reconnect to the office to check pending requests.') : waitingTitle(requests));

    const shell = this.parts.shells;
    setHidden(shell.element, totals.shells === 0);
    if (!totals.shells) {
      this.cursor.clear();
      return;
    }
    shell.count(totals.shells);
    const waits = shellCounterWaits(agents, clock);
    const solo = waits.length === 1;
    const people = solo ? waits[0].agent.name : tr('{0} agents', [formatInt(waits.length)]);
    const label = totals.shells === 1 ? tr('shell running') : tr('shells running');
    setAttr(shell.element, 'aria-label', tr('{0} {1}. Waiting: {2}. Select to move to the next agent.', [formatInt(totals.shells), label, people]));
    const lines: string[] = [];
    for (const { agent, wait } of waits.slice(0, 6)) {
      const heading = shellLine(wait, clock).label;
      lines.push(agent.name + ': ' + heading + ' (' + formatDuration(clock - wait.since) + ')');
    }
    if (waits.length > 6) lines.push(tr('… and {0} more', [waits.length - 6]));
    setTitle(shell.element, tr('Terminal work is still running.\n{0}\nSelect to see a waiting agent.', [lines.join('\n')]));
  }

  private go(source: 'shells' | 'waiting'): void {
    const { ctx } = this;
    const selected = ctx.selection();
    const current = selected?.type === 'agent' ? selected.id : undefined;
    const agents = ctx.store.snapshot?.agents ?? [];
    if (source === 'waiting') {
      if (!ctx.visit && (ctx.store.replaying || (!ctx.store.mock && ctx.store.connection !== 'open'))) return;
      const target = waitingTarget(agents, current, ctx.now(), ctx.prefs.hiddenAccounts, !ctx.visit && (ctx.store.mock || access().permissions));
      if (target?.permission && !ctx.visit) focusPermission(ctx, target.id);
      else if (target) ctx.select({ type: 'agent', id: target.id }, { focus: true });
      return;
    }
    const next = this.cursor.take(shellWaitingAgents(agents, ctx.now()), current);
    if (next !== undefined) ctx.select({ type: 'agent', id: next }, { focus: true });
  }
}
