import { access } from '../net/access';
import type { AgentInfo, PermissionDecision } from '../../../shared/types';
import type { UiContext } from './context';
import { h, setAttr, setHidden, setText, setTitle } from './dom';
import { demoInstallHref } from './office-demo';
import type { ReceiptState } from '../net/decision-receipts';
import { PermissionInteraction } from './permission-interaction';
import { PermissionFocus } from './permission-focus';
import { permissionCardView } from './permission-card-view';
import { mountPermissionHeading } from './permission-card-heading';
import { PermissionDenialEditor } from './permission-denial-editor';
import { mountPermissionRules } from './permission-rule-picker';
import { PermissionToolPanel } from './permission-tool-panel';
import { PermissionQuestions } from './permission-questions';
export { answerFor, buildAnswers, type AskChoice } from './permission-questions';
export { CODEX_PERMISSION_NOTE, destinationLabel, expiryText, isQuestionRequest, permissionOptions } from './permission-card-view';
export { isLoopbackHostname as isLocalHostname } from '../net/access';
import { tr } from '../../../shared/i18n';

/** Event (in ctx.root) that asks for an agent's card to appear: roll up to it and get the focus. */
export const PERMISSION_FOCUS_EVENT = 'bitbuddies:permission-focus';

/** Agents requested to respond, from the oldest request to the most recent. */
export function permissionAgents(agents: readonly AgentInfo[]): AgentInfo[] {
  const queue: { agent: AgentInfo; receivedAt: number }[] = [];
  for (const agent of agents) {
    const request = openRequest(agent);
    if (request) queue.push({ agent, receivedAt: request.createdAt });
  }
  // Equal timestamps keep snapshot order.
  queue.sort((left, right) => left.receivedAt - right.receivedAt);
  return queue.map(entry => entry.agent);
}

function openRequest(agent: AgentInfo) {
  return agent.status === 'offline' || agent.status === 'done' ? undefined : agent.permission;
}

export function permissionCount(agents: readonly AgentInfo[]): number {
  let count = 0;
  for (const agent of agents) if (openRequest(agent)) count++;
  return count;
}

/** Next agent with request after `currentId` (back to first at the end of the queue). */
export function nextPermissionAgent(agents: readonly AgentInfo[], currentId?: string): AgentInfo | undefined {
  const queue = permissionAgents(agents);
  if (currentId) {
    let advance = false;
    for (const agent of queue) {
      if (advance) return agent;
      advance = agent.id === currentId;
    }
  }
  return queue[0];
}

/** Select the agent and ask the card to appear (roll to him and get the focus). */
export function focusPermission(ctx: Pick<UiContext, 'select' | 'root'>, agentId: string): void {
  ctx.select({ type: 'agent', id: agentId }, { focus: true });
  ctx.root.dispatchEvent(new CustomEvent(PERMISSION_FOCUS_EVENT, { detail: agentId }));
}

export function receiptCopy(state: ReceiptState, behavior: PermissionDecision['behavior']): string {
  switch (state) {
    case 'completed': return tr('Codex completed this turn after the decision. Review the result in the chat.');
    case 'received':
    case 'confirming': return tr('Decision received. Further activity is unconfirmed.');
    case 'expired': return tr('Request expired');
    case 'elsewhere': return tr('Already answered outside the office.');
    case 'closed': return tr('Request closed. Check the session.');
    case 'terminal': return tr('Sent back to the terminal');
    case 'unknown': return tr('No confirmation. Check this session before trying again.');
    case 'simulated': return tr('Demo · {0}. No real command was run.', [DONE[behavior]]);
  }
}

const DONE: Record<PermissionDecision['behavior'], string> = { allow: tr("Approved"), deny: tr("Denied"), answer: tr("Answered"), terminal: tr("Sent back to the terminal") };

/**
 * Card "Ask permission" (or "Question for you" in AskUserQuestion ) in the agent's drawer. Add when the request
 * is answered (this way or at the terminal), expire or the agent leaves.
 */
export class PermissionCard {
  private readonly receiptText = h('span');
  private readonly install = h('a', { hidden: true, text: tr('Connect your first agent'), attrs: { rel: 'noreferrer' } });
  readonly receipt = h('p', { class: 'ui-decision-receipt', role: 'status', hidden: true }, this.receiptText, this.install);
  private expiresAt = 0;
  readonly el: HTMLElement;
  private readonly interaction: PermissionInteraction;
  private readonly focusRequest = new PermissionFocus();

  private readonly heading = mountPermissionHeading();
  private readonly toolPanel = new PermissionToolPanel();
  private note: HTMLElement;
  private queue: HTMLElement;
  private approveBtn: HTMLButtonElement;
  private denyBtn: HTMLButtonElement;
  private terminalBtn: HTMLButtonElement;
  private readonly suggestions: ReturnType<typeof mountPermissionRules>;
  private readonly denial: PermissionDenialEditor;
  private status: HTMLElement;
  private remote: HTMLElement;
  private readonly questions: PermissionQuestions;
  private answerBtn: HTMLButtonElement;

  constructor(private ctx: UiContext, private chat = false) {
    const guide = ctx.store.mock && typeof location !== 'undefined' && demoInstallHref(new URL(location.href));
    if (guide) this.install.setAttribute('href', guide);
    const unsubscribe = ctx.store.on('receipt', () => ctx.invalidate());
    ctx.signal?.addEventListener('abort', unsubscribe, { once: true });
    this.interaction = new PermissionInteraction({
      details: (agent, request) => ctx.store.permissionDetail(agent, request),
      send: (request, decision) => ctx.store.decidePermission(request, decision),
    }, () => this.isLocal());
    this.note = h('p', { class: 'ui-perm__note', hidden: true });
    this.queue = h('p', { class: 'ui-perm__queue', hidden: true });
    this.remote = h('p', { class: 'ui-perm__note', hidden: true });

    this.approveBtn = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--allow', type: 'button', on: { click: () => this.send({ behavior: 'allow' }) } }, tr("✓ Approve"));
    this.answerBtn = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--allow', type: 'button', hidden: true, on: { click: () => this.sendAnswer() } }, tr("✓ Answer"));
    this.questions = new PermissionQuestions(() => this.syncAnswer(), () => this.sendAnswer());
    this.denyBtn = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--deny', type: 'button', attrs: { 'aria-expanded': 'false' }, on: { click: () => this.toggleDeny() } }, tr("✕ Deny…"));
    this.terminalBtn = h(
      'button',
      { class: 'ui-btn ui-perm__btn', type: 'button', title: tr("Close the office card and answer the request in your terminal."), on: { click: () => this.send({ behavior: 'terminal' }) } },
      tr("Answer in terminal"),
    );

    this.suggestions = mountPermissionRules(suggestion => { void this.send({ behavior: 'allow', suggestion }); });
    this.denial = new PermissionDenialEditor(
      expanded => this.toggleDeny(expanded),
      () => this.isBusy(),
      decision => { void this.send(decision); },
    );

    this.status = h('p', { class: 'ui-perm__status', role: 'status', attrs: { 'aria-live': 'polite' } });
    this.el = h(
      'section',
      { class: chat ? 'ui-perm ui-perm--chat' : 'ui-perm', hidden: true, tabIndex: -1 },
      this.heading.element,
      this.toolPanel.tool,
      this.toolPanel.preview,
      this.questions.el,
      this.note,
      this.queue,
      this.remote,
      h('div', { class: 'ui-perm__actions' }, this.approveBtn, this.answerBtn, this.denyBtn, this.terminalBtn),
      this.suggestions.element,
      this.denial.el,
      this.status,
    );
    ctx.root.addEventListener(PERMISSION_FOCUS_EVENT, (e) => {
      const { detail } = e as CustomEvent<string>;
      this.focusRequest.request(detail);
      ctx.invalidate();
    });
  }

  /** The card is on display (there is a request for this agent). */
  get visible(): boolean {
    return !this.el.hidden;
  }

  render(agent: AgentInfo | undefined): void {
    const p = agent && openRequest(agent);
    this.expiresAt = p?.expiresAt ?? 0;
    const receipt = !p && agent && !this.ctx.store.replaying && (this.ctx.store.mock || access().permissions)
      ? this.ctx.store.receipts.forAgent(agent) : undefined;
    setHidden(this.receipt, !receipt);
    setHidden(this.install, receipt?.state !== 'simulated' || !this.install.hasAttribute('href'));
    setText(this.receiptText, receipt ? receiptCopy(receipt.state, receipt.behavior) : '');
    this.el.hidden = !p;
    const rebound = this.interaction.bind(agent?.id ?? '', p?.id);
    if (rebound) this.resetEditor();
    if (!agent || !p) {
      return;
    }
    this.interaction.readDetails(() => this.ctx.invalidate());
    const ui = permissionCardView(p, agent, this.ctx.now(), this.interaction.drafting);
    if (this.ctx.store.mock && !ui.question) {
      ui.options.note = tr('Demo · Check the project and action. Approve once or decline with a reason, then check the result.');
    }
    this.heading.update(this.el, this.chat && !ui.question ? { ...ui, title: tr('Permission pending'), label: tr('Permission pending') } : ui);

    const mayRespond = this.isLocal();
    const details = mayRespond ? this.interaction.detail ?? (p.input !== undefined ? p : null) : null;
    this.toolPanel.update(ui.question ? undefined : p, details);
    setHidden(this.questions.el, !ui.question);
    if (ui.question) this.questions.show(p.id, p.questions ?? []);
    for (const [field, content] of [[this.note, ui.options.note], [this.queue, ui.queue]] as const) {
      setHidden(field, !content);
      setText(field, content);
    }
    setText(this.remote, this.expiresAt <= this.ctx.now() ? tr('Request expired')
      : this.ctx.store.connection === 'open' ? tr('This device can only view this request.')
      : tr('Reconnect to the office to answer here.'));
    setHidden(this.remote, mayRespond);
    const busy = this.isBusy();
    setHidden(this.approveBtn, ui.question);
    setHidden(this.answerBtn, !ui.question);
    for (const button of [this.approveBtn, this.denyBtn, this.terminalBtn]) button.disabled = busy;
    this.questions.disable(busy);
    if (ui.question) this.syncAnswer();
    setTitle(this.denyBtn, ui.denialHelp);
    setTitle(this.terminalBtn, ui.terminalHelp);
    setHidden(this.terminalBtn, !ui.options.terminal);
    this.suggestions.update(ui.suggestions, ui.showSuggestions, busy);
    this.denial.update({
      ...ui.options, reasonHint: ui.reasonHint, reasonLabel: ui.reasonLabel,
    }, this.interaction.drafting);
    setAttr(this.denyBtn, 'aria-expanded', String(this.interaction.drafting));
    this.denyBtn.classList.toggle('is-on', this.interaction.drafting);

    this.focusRequest.present(agent.id, this.el, () => {
      const selected = this.ctx.selection();
      const latest = this.ctx.agent(agent.id);
      return selected?.type === 'agent' && selected.id === agent.id && !!latest && openRequest(latest)?.id === p.id;
    });
  }

  private resetEditor(): void {
    this.denial.reset();
    setText(this.status, '');
    this.status.classList.remove('is-error');
    this.toolPanel.clear();
    this.questions.clear();
  }

  private toggleDeny(open = !this.interaction.drafting): void {
    if (!this.interaction.denyDraft(open)) return;
    this.ctx.invalidate();
    if (open) requestAnimationFrame(() => { if (this.interaction.drafting) this.denial.focus(); });
    else this.denyBtn.focus();
  }

  private async send(decision: PermissionDecision): Promise<void> {
    const result = await this.interaction.submit(decision, () => tr('No confirmation. Check this session before trying again.'), () => {
      this.status.classList.remove('is-error');
      setText(this.status, tr("Sending the answer…"));
      this.ctx.invalidate();
    });
    if (!result?.stillCurrent()) return;
    if (result.error) {
      this.status.classList.add('is-error');
      setText(this.status, result.error);
    } else {
      const confirmed = DONE[decision.behavior];
      setText(this.status, confirmed + '.');
      this.ctx.announce(confirmed + ': ' + (this.ctx.agent(result.agent)?.name ?? tr("agent")) + '.');
    }
    this.ctx.invalidate();
  }

  /** This page can answer (local port, or remote with permissions released; or mock mode). */
  private isLocal(): boolean {
    const { store } = this.ctx;
    return !store.replaying && this.expiresAt > this.ctx.now()
      && (store.mock || (access().permissions && store.connection === 'open'));
  }

  /** No reply now: sending, already answered or open page from outside the computer. */
  private isBusy(): boolean {
    return this.interaction.blocked;
  }

  /** Call Answer only with all the questions answered. */
  private syncAnswer(): void {
    const ready = !!this.questions.answers();
    this.answerBtn.disabled = this.isBusy() || !ready;
    setTitle(this.answerBtn, ready ? tr("Send the answers to the agent") : tr("Complete each answer. If you choose Other, write a reply in its text field."));
  }

  private sendAnswer(): void {
    const answers = this.questions.answers();
    if (answers && !this.isBusy()) void this.send({ behavior: 'answer', answers });
  }
}
