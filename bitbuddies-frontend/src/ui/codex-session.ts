import { tr } from '../../../shared/i18n';
import type { AgentInfo } from '../../../shared/types';
import { conversationFileLink, tabAction, type CodexMessage, type CodexTab, type CodexWorkspace } from './codex-workspace';
import type { UiContext } from './context';
import { h, setHidden, setText } from './dom';
import { renderMarkdown } from './markdown';
import { ChoiceMenu } from './component-motion';
import { ProjectComposer } from './project-composer';
import { completedWorkspaceReply, markVisibleReply } from './session-reply';

export class CodexSession {
  readonly el: HTMLElement;
  private tab: CodexTab | undefined;
  private agent: AgentInfo | undefined;
  private composer: ProjectComposer;
  private log = h('div', { class: 'cp-messages', role: 'log', attrs: { 'aria-live': 'polite' } });
  private transcript = h('div', { class: 'cp-transcript', attrs: { 'aria-label': tr("Session conversation"), tabindex: 0 } }, this.log);
  private review = h('div', { class: 'cp-review', hidden: true });
  private feedback = h('p', { class: 'cp-feedback', role: 'status', hidden: true });
  private close = h('button', { class: 'cp-quiet-button', type: 'button', text: tr("Close session") });
  private transcriptKey = '';
  private transcriptMessages: readonly CodexMessage[] | undefined;
  private reviewKey = '';
  private problem = '';

  constructor(private ctx: UiContext, private workspace: CodexWorkspace) {
    this.composer = new ProjectComposer(
      'codex-session-message',
      (id, text, attachments, skills) => this.act(id, 'turn', { text, attachments, skills }),
      project => workspace.skills(project),
      workspace.images,
    );
    this.close.addEventListener('click', () => {
      if (this.tab) void this.act(this.tab.id, 'close', {});
    });
    this.transcript.addEventListener('scroll', () => this.rememberVisibleReply(), { passive: true });
    this.el = h('div', { class: 'cp-session', hidden: true },
      this.review, this.composer.el, this.feedback, this.transcript, this.close,
    );
  }

  render(agent: AgentInfo | undefined): boolean {
    const tab = agent && this.workspace.tabFor(agent);
    const changed = this.tab?.id !== tab?.id;
    if (changed) this.problem = '';
    this.tab = tab;
    this.agent = agent;
    setHidden(this.el, !tab);
    if (!tab || !agent) {
      this.composer.render(undefined);
      return false;
    }

    const ready = this.workspace.ready && !this.workspace.busy;
    this.composer.render({
      key: tab.id, name: agent.name, first: false, pending: this.workspace.busy,
      enabled: ready && tab.status !== 'closing', attachments: this.workspace.data?.attachments === true,
      skillProject: tab.project,
    });
    if (changed) this.composer.checkDictation();

    const reason = this.problem || this.workspace.refreshError || tab.error ||
      (!this.workspace.ready ? tr("Codex is not available on the office computer yet.") : '');
    setText(this.feedback, reason);
    setHidden(this.feedback, !reason);
    this.close.disabled = !ready || tab.status !== 'idle';

    const key = JSON.stringify([tab.id, agent.name, tab.status]);
    if (key !== this.transcriptKey || this.transcriptMessages !== tab.messages) {
      this.transcriptKey = key;
      this.transcriptMessages = tab.messages;
      const follow = changed || this.transcript.scrollHeight - this.transcript.scrollTop - this.transcript.clientHeight < 42;
      this.log.replaceChildren(...tab.messages.map(message => this.message(tab.id, agent.name, message)));
      const status = tab.status === 'working' ? tr("{0} is working…", [agent.name]) :
        tab.status === 'queued' ? tr("Queued") : tab.status === 'closing' ? tr("Closing…") : '';
      if (status) this.log.append(h('p', { class: 'cp-system-event', text: status }));
      setHidden(this.transcript, !this.log.childElementCount);
      if (follow) this.transcript.scrollTop = this.transcript.scrollHeight;
    }
    this.renderReview(tab, ready);
    this.rememberVisibleReply();
    return true;
  }

  private rememberVisibleReply(): void {
    const { tab, agent } = this;
    if (!tab || !agent || this.el.hidden || !this.workspace.ready || this.ctx.store.replaying) return;
    const reply = completedWorkspaceReply(agent, tab);
    if (!reply) return;
    const body = this.log.lastElementChild?.querySelector<HTMLElement>('.cp-message-body');
    if (body && markVisibleReply(agent, reply, body, this.transcript)) this.ctx.invalidate();
  }

  dismissSkills(): boolean {
    return !this.el.hidden && this.composer.dismissSkills();
  }

  private message(tab: string, name: string, message: CodexMessage): HTMLElement {
    const fromUser = message.role === 'user';
    const heading = h('h3', { text: fromUser ? tr("You") : name });
    if (message.queued || message.failed) heading.append(h('span', {
      class: 'cp-queue-label', text: message.failed ? tr("Failed") : tr("Queued"),
    }));
    const content = h('div', { class: 'cp-message-card' }, heading);
    if (message.text) {
      if (fromUser) content.append(h('p', { text: message.text }));
      else content.append(h('div', { class: 'cp-message-body' }, renderMarkdown(message.text,
        path => conversationFileLink(tab, message.id, path))));
    }
    if (message.attachments?.length) content.append(h('ul', { class: 'cp-message-files' },
      ...message.attachments.map(file => {
        const image = this.workspace.images.get(file.id);
        return h('li', { class: 'cp-message-file' },
          image ? h('img', { attrs: { src: image, alt: '' } }) : null, file.name,
        );
      }),
    ));
    return h('article', { class: 'cp-message', attrs: { 'data-role': fromUser ? 'user' : 'agent' } }, content);
  }

  private renderReview(tab: CodexTab, ready: boolean): void {
    const intervention = tab.intervention;
    const key = intervention ? `${tab.id}:${intervention.id}` : '';
    if (key !== this.reviewKey) {
      this.reviewKey = key;
      this.review.replaceChildren();
      if (intervention) {
        const { id, title, detail, questions } = intervention;
        const form = h('form', {}, h('strong', { text: title }));
        if (detail) form.append(h('p', { text: detail }));
        const fields = questions.map((question, index) => {
          if (question.options.length && !question.other) {
            const menu = new ChoiceMenu(
              `cp-review-q-${index}`,
              question.label,
              [
                { value: '', label: tr("Choose an option") },
                ...question.options.map(option => ({ value: option, label: option })),
              ],
              () => {},
            );
            menu.setValue('');
            form.append(h('div', { class: 'cp-review-field' }, h('span', { text: question.label }), menu.el));
            return [question.id, menu] as const;
          }
          const field = h('input', { type: question.secret ? 'password' : 'text', attrs: { required: true, maxlength: 4000, autocomplete: 'off' } });
          form.append(h('label', {}, question.label, h('span', { class: 'bb-field' }, field)));
          return [question.id, field] as const;
        });
        form.append(
          h('button', { class: 'cp-primary', type: 'submit', text: fields.length ? tr("Reply") : tr("Allow once") }),
          h('button', { class: 'cp-quiet-button', type: 'button', text: fields.length ? tr("Skip") : tr("Deny"),
            on: { click: () => void this.act(tab.id, 'decision', { id, accept: false }) } }),
        );
        form.addEventListener('submit', event => {
          event.preventDefault();
          const missing = fields.find(([, field]) => field instanceof ChoiceMenu && !field.value);
          if (missing && missing[1] instanceof ChoiceMenu) {
            missing[1].trigger.focus();
            return;
          }
          void this.act(tab.id, 'decision', { id, accept: true, answers: Object.fromEntries(fields.map(([key, field]) => [key, field.value])) });
        });
        this.review.append(form);
      }
    }
    setHidden(this.review, !intervention);
    this.review.querySelectorAll<HTMLButtonElement>('button:not(.bb-choice__item)').forEach(button => { button.disabled = !ready; });
  }

  private async act(id: string, action: 'turn' | 'close' | 'decision', data: object): Promise<boolean> {
    if (!this.workspace.available() || this.workspace.busy || this.tab?.id !== id) return false;
    this.problem = '';
    try {
      await this.workspace.act(tabAction(id, action), data);
      return true;
    } catch (error) {
      this.problem = error instanceof Error ? error.message : tr("Could not send the request.");
      this.ctx.invalidate();
      return false;
    }
  }
}
