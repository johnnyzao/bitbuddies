import type { AgentInfo, TerminalEntry } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { isDemoId } from '../../../shared/timeline';
import { createAvatar } from './avatar';
import type { UiContext } from './context';
import { h, setHidden, setText } from './dom';
import { safeLocalStorage } from './prefs';
import { providerOf } from './provider';
import { dismissAgent } from './ptyapi';
import { TerminalConfirmation } from './terminal-confirmation';
import { canTransfer, launchTransfer, transferEngine, TransferNotStarted } from './work-transfer-launch';
import { dueForTransfer, transferExcerpt, transferKey, TRANSFER_MAX } from './work-transfer-model';
import './work-transfer.css';

type Decision = 'declined' | 'submitted' | 'passed';
const memory = new Map<string, Decision>();

function decision(key: string): Decision | undefined {
  try { return (safeLocalStorage()?.getItem(key) as Decision | null) || memory.get(key); }
  catch { return memory.get(key); }
}

function remember(key: string, value?: Decision): void {
  if (value) memory.set(key, value);
  else memory.delete(key);
  try {
    const storage = safeLocalStorage();
    if (value) storage?.setItem(key, value);
    else storage?.removeItem(key);
  } catch { /* The in-memory decision applies until the office reloads. */ }
}

export function transferAvailable(ctx: UiContext, agent: AgentInfo | undefined): boolean {
  return !!agent && canTransfer(ctx, agent) && dueForTransfer(agent, ctx.store.room(agent.roomId)?.path ?? '', ctx.prefs.workTransferTokens) &&
    !decision(transferKey(agent, ctx.store.mock));
}

interface Review { agent: AgentInfo; folder: string; key: string; draft: string; edited: boolean }

export class WorkTransfer {
  private readonly destination = h('p', { class: 'ui-muted' });
  private readonly draft = h('textarea', { class: 'ui-rename__input', attrs: { rows: '6', maxlength: String(TRANSFER_MAX) } });
  private readonly send = h('button', { type: 'button', class: 'ui-btn ui-work-transfer__send', text: tr('Pass work') });
  private readonly stay = h('button', { type: 'button', class: 'ui-btn', text: tr('Continue in this session') });
  private readonly dismiss = h('button', { type: 'button', class: 'ui-btn ui-btn--dismiss', hidden: true,
    text: tr('Dismiss'), title: tr('Dismiss this session from the office. Reopen it from history or resume it in the terminal.') });
  private readonly feedback = h('p', { class: 'ui-muted', role: 'status' });
  readonly el = h('section', { class: 'ui-work-transfer', hidden: true, attrs: { 'aria-label': tr('Pass work') } },
    h('h3', { text: tr('Pass work') }), this.destination,
    h('label', {}, h('span', { text: tr('Context to pass on') }), this.draft),
    h('div', { class: 'ui-work-transfer__actions' }, this.stay, this.dismiss, this.send), this.feedback);
  private readonly dismissalConfirmation: TerminalConfirmation<string>;
  private review?: Review;
  private busy?: { key: string; action: 'dismiss' | 'send' };

  constructor(private readonly ctx: UiContext) {
    this.dismissalConfirmation = new TerminalConfirmation(4000, () => this.refresh());
    this.draft.addEventListener('input', () => {
      if (!this.review) return;
      this.review.draft = this.draft.value;
      this.review.edited = true;
      this.render(this.review.agent);
    });
    this.send.addEventListener('click', () => void this.approve());
    this.dismiss.addEventListener('click', () => void this.confirmDismissal());
    this.dismiss.addEventListener('blur', () => {
      if (!this.review || !this.dismissalConfirmation.isArmed(this.review.key)) return;
      this.dismissalConfirmation.reset();
      this.refresh();
    });
    this.stay.addEventListener('click', () => {
      const current = this.review;
      if (!current || decision(current.key) || this.busy) return;
      remember(current.key, 'declined');
      this.close();
      this.ctx.invalidate();
    });
    window.addEventListener('storage', event => {
      if (event.key?.startsWith('bitbuddies:work-transfer:')) this.ctx.invalidate();
    }, { signal: ctx.signal });
  }

  open(agent: AgentInfo, entries: Iterable<TerminalEntry>): void {
    const room = this.ctx.store.room(agent.roomId);
    if (!room?.path || !transferAvailable(this.ctx, agent)) return;
    const key = transferKey(agent, this.ctx.store.mock);
    if (this.review?.key !== key) {
      this.dismissalConfirmation.reset();
      this.review = { agent, folder: room.path, key, draft: '', edited: false };
      this.draft.value = '';
      setText(this.feedback, '');
    }
    setText(this.destination, tr('Review this context before sending it to a new {0} session in {1}.', [transferEngine[providerOf(agent)], room.name]));
    this.suggest(agent, entries);
    this.render(agent);
    this.draft.focus({ preventScroll: true });
  }

  suggest(agent: AgentInfo, entries: Iterable<TerminalEntry>): void {
    const review = this.review;
    if (review?.agent.id !== agent.id || review.edited || review.agent.sessionId !== agent.sessionId) return;
    const { request, reply } = transferExcerpt(entries);
    const lines = [tr('Continue the work described below. Check the current files before taking the next step.')];
    const goal = request || agent.task || agent.title;
    if (goal) lines.push(tr('Latest request\n{0}', [goal]));
    if (reply) lines.push(tr('Latest reply\n{0}', [reply]));
    const files = agent.changedFiles?.slice(0, 12).join('\n').slice(0, 650);
    if (files) lines.push(tr('Files changed\n{0}', [files]));
    if (lines.length > 1) this.draft.value = review.draft = lines.join('\n\n').slice(0, TRANSFER_MAX);
    this.render(agent);
  }

  close(): void {
    this.dismissalConfirmation.reset();
    this.review = undefined;
    this.draft.value = '';
    setHidden(this.el, true);
  }

  render(agent: AgentInfo | undefined): void {
    const review = this.review;
    const current = !!review && agent?.id === review.agent.id && agent.sessionId === review.agent.sessionId;
    setHidden(this.el, !current);
    if (!review || !current) return;
    const pending = this.busy?.key === review.key;
    const done = !!decision(review.key);
    const canDismiss = this.canDismiss(agent);
    const dismissing = pending && this.busy?.action === 'dismiss';
    const armed = this.dismissalConfirmation.isArmed(review.key);
    this.draft.readOnly = pending || done;
    this.stay.disabled = !!this.busy || done;
    setHidden(this.dismiss, !canDismiss && !dismissing);
    this.dismiss.disabled = !!this.busy;
    this.dismiss.classList.toggle('is-danger', armed);
    setText(this.dismiss, dismissing ? tr('Dismissing…') : armed
      ? agent.status === 'working' ? tr('End active?') : tr('Confirm?')
      : tr('Dismiss'));
    this.send.disabled = !!this.busy || done || !review.draft.trim() || !transferAvailable(this.ctx, agent);
  }

  private refresh(): void {
    this.render(this.review && this.ctx.agent(this.review.agent.id));
    this.ctx.invalidate();
  }

  private canDismiss(agent: AgentInfo): boolean {
    return !this.ctx.store.mock && !isDemoId(agent.id) && transferAvailable(this.ctx, agent);
  }

  private async confirmDismissal(): Promise<void> {
    const review = this.review;
    const source = review && this.ctx.agent(review.agent.id);
    if (!review || !source || this.busy || transferKey(source, this.ctx.store.mock) !== review.key || !this.canDismiss(source)) return;
    if (!this.dismissalConfirmation.accept(review.key)) return;
    this.busy = { key: review.key, action: 'dismiss' };
    setText(this.feedback, '');
    this.refresh();
    try {
      await dismissAgent(source.id);
      if (this.review === review) this.close();
      this.ctx.announce(tr('{0}: session ended.', [source.name]));
    } catch (error) {
      if (this.review === review) setText(this.feedback, tr("Couldn't end it: {0}", [error instanceof Error ? error.message : String(error)]));
    } finally {
      this.busy = undefined;
      this.refresh();
    }
  }

  private async approve(): Promise<void> {
    const review = this.review;
    const source = review && this.ctx.agent(review.agent.id);
    const payload = review?.draft.trim();
    if (!review || !source || !payload || payload.includes('\0') || payload.length > TRANSFER_MAX || this.busy || !transferAvailable(this.ctx, source)) return;
    this.busy = { key: review.key, action: 'send' };
    const start = async () => {
      if (this.review !== review || !transferAvailable(this.ctx, this.ctx.agent(source.id))) return;
      remember(review.key, 'submitted');
      this.ctx.invalidate();
      setText(this.feedback, tr('Starting the next session…'));
      this.render(source);
      try {
        const target = await launchTransfer(this.ctx, source, review.folder, payload);
        remember(review.key, 'passed');
        if (this.review === review) setText(this.feedback, tr('Work passed to {0}. The original session remains available.', [target.name]));
        if (!this.ctx.signal?.aborted) this.animate(source, target);
      } catch (error) {
        if (error instanceof TransferNotStarted) remember(review.key);
        if (this.review === review) setText(this.feedback, error instanceof TransferNotStarted ? error.message :
          tr('The new session could not be confirmed. Check the chat list before trying again.'));
      }
    };
    try {
      if (navigator.locks && !this.ctx.store.mock) await navigator.locks.request(review.key, { ifAvailable: true }, lock => lock ? start() : undefined);
      else await start();
    } finally {
      this.busy = undefined;
      this.refresh();
    }
  }

  private animate(source: AgentInfo, target: AgentInfo): void {
    const actor = (agent: AgentInfo, line: string) => h('div', { class: 'ui-work-pass__person' },
      createAvatar(agent, 'md'), h('span', {}, h('strong', { text: agent.name }), h('span', { text: line })));
    const el = h('div', { class: 'ui-work-pass', attrs: { 'aria-hidden': 'true' } },
      actor(source, tr('Over to you.')), actor(target, tr('I’ll take it from here.')));
    const first = this.ctx.world.screenPositionOf(source.id);
    const second = this.ctx.world.screenPositionOf(target.id);
    if (first && second) {
      el.style.setProperty('--pass-x', `${(first.x + second.x) / 2}px`);
      el.style.setProperty('--pass-y', `${Math.min(first.y, second.y) - 48}px`);
    }
    this.ctx.root.append(el);
    setTimeout(() => el.remove(), 1750);
    this.ctx.announce(tr('Work passed to {0}. The original session remains available.', [target.name]));
  }
}
