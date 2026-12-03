import type { AgentInfo } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import type { UiContext } from './context';
import { h, setHidden, setText, setTitle } from './dom';
import type { PtyControl } from './pty';
import { ptyControllable } from './ptyapi';
import { TerminalConfirmation } from './terminal-confirmation';

type Action = 'stop' | 'takeover';

const actionTitle = {
  stop: () => tr("Stop this Claude Code session and keep its conversation in history."),
  takeover: () => tr("Move the active conversation into this terminal. The original process stops before input is enabled here."),
};
const actionLabel = {
  stop: () => tr("End"),
  takeover: () => tr("Take over here"),
};
const actionProgress = {
  stop: () => tr("Ending…"),
  takeover: () => tr("Taking over…"),
};

export class TermActions {
  readonly el: HTMLElement;
  private readonly feedback = h('span', { class: 'ui-termact__msg', role: 'status', hidden: true });
  private readonly controls: ReadonlyArray<readonly [Action, HTMLButtonElement]>;
  private readonly confirmation: TerminalConfirmation<Action>;
  private agent: AgentInfo | null = null;
  private owned: string | null = null;
  private selection = 0;
  private running = false;

  constructor(
    private readonly ctx: UiContext,
    private readonly pty: PtyControl,
    public withTakeover: boolean,
    private readonly onStop?: () => Promise<void>,
  ) {
    this.confirmation = new TerminalConfirmation(4000, () => ctx.invalidate());
    this.controls = [
      ['takeover', this.button('takeover', 'accent')],
      ['stop', this.button('stop', 'danger')],
    ];
    this.el = h('span', { class: 'ui-termact', hidden: true }, this.feedback, ...this.controls.map(([, button]) => button));
  }

  render(agent: AgentInfo | null, owned: string | null = null): void {
    if (this.agent?.id !== agent?.id || this.owned !== owned) {
      this.selection++;
      this.confirmation.reset();
      this.report('');
    }
    this.agent = agent;
    this.owned = owned;
    const available = owned !== null || (this.pty.enabled && ptyControllable(agent));
    setHidden(this.el, !available);
    if (!available) this.confirmation.reset();
    for (const [action, button] of this.controls) {
      const armed = this.confirmation.isArmed(action);
      setHidden(button, action === 'takeover' && !this.withTakeover);
      if (action === 'stop') setTitle(button, owned ? tr("Ends this Antigravity terminal session") : actionTitle.stop());
      button.disabled = this.running;
      button.classList.toggle('is-confirm', armed);
      setText(button, armed ? tr("Confirm?") : actionLabel[action]());
    }
  }

  private button(action: Action, tone: string): HTMLButtonElement {
    return h('button', {
      class: 'ui-btn ui-btn--sm ui-btn--' + tone,
      type: 'button',
      attrs: { title: actionTitle[action]() },
      on: { click: () => void this.execute(action) },
    });
  }

  private async execute(action: Action): Promise<void> {
    const agent = this.agent;
    if (this.running || (!this.owned && (!agent || !this.pty.enabled || !ptyControllable(agent)))) return;
    if (action === 'takeover' && (!this.withTakeover || !agent)) return;
    if (!this.confirmation.accept(action)) return;
    const selection = this.selection;
    this.running = true;
    this.report(actionProgress[action]());
    this.ctx.invalidate();
    try {
      if (action === 'takeover' && agent) await this.pty.takeover(agent.id);
      else if (this.onStop) await this.onStop();
      else if (agent) await this.pty.stop(agent.id);
      if (this.selection === selection) this.report('');
    } catch (error) {
      if (this.selection === selection) {
        this.report(tr("Didn't work: {0}", [error instanceof Error ? error.message : String(error)]), true);
      }
    } finally {
      this.running = false;
      this.ctx.invalidate();
    }
  }

  private report(message: string, failed = false): void {
    setText(this.feedback, message);
    setTitle(this.feedback, message);
    setHidden(this.feedback, message === '');
    this.feedback.classList.toggle('is-error', failed);
  }
}
