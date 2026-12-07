import { ASK_TOOL } from '../../../shared/answers';
import { tr } from '../../../shared/i18n';
import type { AgentInfo, AskQuestion, PermissionRequestInfo } from '../../../shared/types';
import { access } from '../net/access';
import type { UiContext } from './context';
import { h, setHidden, setText, setTitle } from './dom';
import { PermissionInteraction } from './permission-interaction';
import { PermissionQuestions, questionOverview } from './permission-questions';

export function liveChatQuestion(agent: AgentInfo | undefined, now: number): PermissionRequestInfo | undefined {
  const request = agent?.permission;
  if (agent?.status === 'waiting' && request?.tool === ASK_TOOL &&
    (request.provider === undefined || request.provider === 'claude') &&
    request.expiresAt > now && request.questions?.length) return request;
}

/** Questions a Claude background job asks in its own view: BitBuddies can show them but not answer them. */
export function terminalChatQuestion(agent: AgentInfo | undefined): AskQuestion[] | undefined {
  const activity = agent?.activity;
  if (agent?.status === 'waiting' && !agent.permission && activity?.kind === 'ask' && activity.questions?.length) {
    return activity.questions;
  }
}

export class TerminalQuestion {
  readonly el: HTMLElement;
  private readonly body = h('div', { class: 'ui-ask' });
  private readonly hint = h('p', { class: 'ui-ask__answer-hint' });
  private readonly status = h('p', { class: 'ui-perm__status', role: 'status' });
  private readonly open: HTMLButtonElement;
  private agentId = '';
  private last = '';

  constructor(private readonly ctx: UiContext) {
    this.open = h('button', { type: 'button', class: 'ui-btn ui-perm__btn ui-perm__btn--allow',
      text: tr("Answer in the terminal"), on: { click: () => { void this.attach(); } } });
    this.el = h('section', { class: 'ui-perm ui-chat-question', role: 'region', attrs: { 'data-kind': 'ask', 'aria-label': tr("Agent's questions") } },
      h('strong', { class: 'ui-perm__title', text: tr("Agent's questions") }),
      this.body, this.hint, h('div', { class: 'ui-perm__actions' }, this.open), this.status);
  }

  private get attachable(): boolean {
    return !!this.ctx.terminals?.antigravityAvailable && !this.ctx.store.replaying && !this.ctx.store.mock;
  }

  private async attach(): Promise<void> {
    const id = this.agentId;
    if (!id || !this.attachable || this.open.disabled) return;
    this.open.disabled = true;
    setText(this.status, tr("Opening Claude Code…"));
    this.status.classList.remove('is-error');
    try {
      await this.ctx.terminals?.attachJob(id);
      if (this.agentId === id) setText(this.status, '');
    } catch (error) {
      if (this.agentId !== id) return;
      setText(this.status, tr("Didn't work: {0}", [error instanceof Error ? error.message : String(error)]));
      this.status.classList.add('is-error');
    } finally {
      this.open.disabled = false;
    }
  }

  render(agent: AgentInfo | undefined): HTMLElement | undefined {
    if ((agent?.id ?? '') !== this.agentId) {
      this.agentId = agent?.id ?? '';
      setText(this.status, '');
    }
    const attachable = this.attachable && !!agent?.claudeJobId;
    setHidden(this.open, !attachable);
    setText(this.hint, attachable
      ? tr("Open the session in a terminal here to answer. The session keeps running.")
      : tr("This session asks in Claude Code. Answer there to continue."));
    const questions = terminalChatQuestion(agent);
    const revision = questions ? JSON.stringify(questions) : '';
    if (revision !== this.last) {
      this.last = revision;
      this.body.replaceChildren(questions ? questionOverview(questions) : '');
    }
    return questions && this.el;
  }
}

/** Reuses the office decision channel. Transcript rows alone never authorize an answer. */
export class ChatQuestion {
  readonly el: HTMLElement;
  private readonly interaction: PermissionInteraction;
  private readonly questions: PermissionQuestions;
  private readonly answer: HTMLButtonElement;
  private readonly status = h('p', { class: 'ui-perm__status', role: 'status' });
  private readonly mayRespond: () => boolean;

  constructor(private readonly ctx: UiContext) {
    this.mayRespond = () => !ctx.store.replaying && (ctx.store.mock || access().permissions);
    this.interaction = new PermissionInteraction({
      details: (agent, request) => ctx.store.permissionDetail(agent, request),
      send: (request, decision) => ctx.store.decidePermission(request, decision),
    }, this.mayRespond);
    this.questions = new PermissionQuestions(() => this.sync(), () => { void this.submit(); });
    this.answer = h('button', { type: 'button', class: 'ui-btn ui-perm__btn ui-perm__btn--allow',
      text: tr("Send answers"), on: { click: () => { void this.submit(); } } });
    this.el = h('section', { class: 'ui-perm ui-chat-question' },
      h('strong', { class: 'ui-perm__title', text: tr("Agent's questions") }),
      this.questions.el, h('div', { class: 'ui-perm__actions' }, this.answer), this.status);
  }

  render(agent: AgentInfo | undefined): PermissionRequestInfo | undefined {
    const request = this.mayRespond() ? liveChatQuestion(agent, this.ctx.now()) : undefined;
    if (this.interaction.bind(agent?.id ?? '', request?.id)) {
      this.questions.clear();
      this.message('');
    }
    if (request?.questions) {
      this.questions.show('chat-' + request.id, request.questions);
      setHidden(this.questions.el, false);
      this.sync();
    }
    return request;
  }

  private message(text: string, error = false): void {
    setText(this.status, text);
    this.status.classList.toggle('is-error', error);
  }

  private sync(): void {
    const ready = !!this.questions.answers();
    this.questions.disable(this.interaction.blocked);
    this.answer.disabled = this.interaction.blocked || !ready;
    setTitle(this.answer, ready ? tr("Send the answers to the agent")
      : tr("Complete each answer. If you choose Other, write a reply in its text field."));
  }

  private async submit(): Promise<void> {
    const answers = this.questions.answers();
    if (!answers) return;
    const reply = await this.interaction.submit({ behavior: 'answer', answers },
      () => tr("Couldn't reach BitBuddies. Answer in the terminal."), () => {
        this.message(tr("Sending the answer…"));
        this.sync();
      });
    if (!reply?.stillCurrent()) return;
    this.message(reply.error ?? tr("Answered"), !!reply.error);
    if (!reply.error) this.ctx.announce(tr("Answered in BitBuddies"));
    this.sync();
  }
}
