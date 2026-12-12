import { messageError } from '../../../shared/messages';
import { tr } from '../../../shared/i18n';
import type { AgentInfo } from '../../../shared/types';
import { CodexReview } from './codex-review';
import { tabAction, type CodexTab, type CodexWorkspace } from './codex-workspace';
import type { UiContext } from './context';
import { h, setText } from './dom';
import { relativeTime } from './format';

export function turnActivity(agent: AgentInfo, startedAt: number): number {
  return Math.max(startedAt, agent.activity?.at ?? 0, ...agent.recent.map(event => event.at));
}

export class CodexTurnControls {
  private readonly review = new CodexReview((id, action, data) => this.act(id, action, data));
  private readonly status = h('span');
  private readonly problem = h('p', { attrs: { role: 'alert' } });
  private readonly actions = h('div', { class: 'cp-review' });
  private readonly el = h('div', {}, this.review.el, this.actions, this.problem);
  private key = '';
  private selected?: string;

  constructor(private ctx: UiContext, private workspace: CodexWorkspace,
    private append: (id: string, text: string) => boolean) {}

  render(agent?: AgentInfo): { el: HTMLElement; decision: boolean } | undefined {
    const tab = agent && this.workspace.tabFor(agent);
    this.selected = tab?.id;
    if (!tab || !agent) {
      this.key = '';
      this.review.clear();
      return;
    }
    const now = this.ctx.now();
    const waiting = !!tab.intervention;
    const running = !waiting && tab.status === 'working' && tab.canInterrupt && tab.workId && tab.startedAt && now - tab.startedAt >= 60_000;
    const restart = tab.interrupted && tab.error && tab.status === 'idle' ? messageError(tab.error) : '';
    const failed = tab.error && tab.status === 'idle' ? tab.messages.filter(m => m.failed && m.role === 'user') : [];
    const key = [tab.id, tab.workId, tab.intervention?.id, restart, !!running, tab.interruptPending, ...failed.map(m => m.id)].join(':');
    if (key !== this.key) {
      this.key = key;
      this.problem.textContent = '';
      this.actions.replaceChildren();
      if (running) this.showRunning(tab);
      if (restart) this.actions.append(h('p', { text: restart }));
      for (const message of failed) {
        const recover = h('button', { type: 'button', class: 'cp-quiet-button', text: tr("Recover draft") });
        recover.onclick = () => {
          if (this.append(agent.id, message.text)) recover.disabled = true;
          else setText(this.problem, tr("Could not add this text to the draft."));
        };
        this.actions.append(h('details', {}, h('summary', { text: tr("Review unsent or interrupted message") }),
          h('p', { text: message.text }), recover));
      }
    }
    this.review.render(tab, !this.workspace.busy && !this.workspace.refreshError, now);
    this.actions.hidden = waiting || (!running && !restart && !failed.length);
    if (!waiting && this.actions.hidden) return;
    if (running && tab.startedAt) setText(this.status, tr("Last activity {0}", [relativeTime(turnActivity(agent, tab.startedAt), now)]));
    return { el: this.el, decision: waiting };
  }

  private showRunning(tab: CodexTab): void {
    this.actions.append(this.status, ' ');
    if (tab.interruptPending) {
      this.actions.append(tr("Interruption requested"));
      return;
    }
    const button = h('button', { type: 'button', class: 'cp-quiet-button', text: tr("Interrupt turn") });
    button.onclick = () => {
      if (!window.confirm(tr("Interrupt only this Codex turn? Queued messages will be available for review."))) return;
      void this.act(tab.id, 'interrupt', { work: tab.workId, thread: tab.thread });
    };
    this.actions.append(button);
  }

  private async act(id: string, action: 'decision' | 'interrupt', data: object): Promise<void> {
    if (this.selected !== id || this.workspace.busy || !this.workspace.available()) return;
    const key = this.key;
    try {
      await this.workspace.act(tabAction(id, action), data);
    } catch (error) {
      if (key === this.key) setText(this.problem, error instanceof Error ? error.message : tr("Could not send the request."));
    }
  }
}
