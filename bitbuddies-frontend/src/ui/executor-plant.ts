import { tr } from '../../../shared/i18n';
import { executorSessionUrl, type ExecutorAction, type ExecutorPlant, type ExecutorSession } from '../net/executor-plant';
import { h, iconButton, setHidden } from './dom';
import { formatInt } from './format';
import { ICONS } from './icons';
import { PopupShell } from './popup-shell';
import './executor-plant.css';

const label = (action: ExecutorAction): string => {
  switch (action) {
    case 'chat': return tr('Open chat');
    case 'terminal': return tr('Open terminal');
    case 'deliveries': return tr('Deliveries');
    case 'preview': return tr('Web preview');
  }
};

const actions: readonly ExecutorAction[] = ['chat', 'terminal', 'deliveries', 'preview'];

export class ExecutorPlantMenu {
  readonly button: HTMLButtonElement;
  readonly el: HTMLDialogElement;
  private readonly body = h('div', { class: 'ui-executor-plant__body' });
  private readonly shell: PopupShell;
  private selected?: string;
  private signature?: string;

  constructor(private readonly plant: ExecutorPlant, signal: AbortSignal) {
    this.button = iconButton(ICONS.office, tr('Other computers'), () => this.open());
    this.button.hidden = true;
    this.el = h('dialog', { class: 'ui-executor-plant', attrs: { 'aria-label': tr('Other computers') } },
      h('header', {}, h('h2', { text: tr('Other computers') }),
        iconButton(ICONS.close, tr('Close'), () => this.shell.close())), this.body);
    this.shell = new PopupShell(this.el, () => this.shell.close());
    const off = plant.subscribe(() => {
      setHidden(this.button, plant.machines.length === 0);
      if (this.el.open) this.update();
    });
    signal.addEventListener('abort', off, { once: true });
  }

  openSession(id: string): boolean {
    if (!this.plant.target(id)) return false;
    this.open(id);
    return true;
  }

  private open(id?: string): void {
    this.selected = id;
    this.signature = undefined;
    this.update();
    this.shell.show();
  }

  private update(): void {
    const target = this.selected ? this.plant.target(this.selected) : undefined;
    const rows = this.selected ? (target ? [{ ...target.machine, floor: { rooms: [], agents: [target.agent] } }] : [])
      : this.plant.machines;
    const signature = JSON.stringify(rows.map(machine => [machine.origin, machine.name, machine.online, machine.binding,
      machine.floor?.agents.map(agent => [agent.id, agent.sessionId, agent.account, agent.name, agent.status, agent.tokensIn, agent.tokensOut])]));
    if (signature === this.signature) return;
    this.signature = signature;
    this.body.replaceChildren(...(rows.length ? rows.map(machine => h('section', {},
      h('h3', { text: machine.online ? machine.name : tr('{0} (offline)', [machine.name]) }),
      ...(machine.floor?.agents ?? []).filter(agent => this.selected || agent.kind === 'main')
        .map(agent => this.session({ machine, agent })))) : [h('p', { text: tr('Connection unavailable') })]));
  }

  private session(target: ExecutorSession): HTMLElement {
    const { machine, agent } = target;
    const data = [agent.provider === 'codex' ? 'Codex' : agent.provider === 'claude' ? 'Claude Code'
      : agent.provider === 'antigravity' ? 'Antigravity' : '', agent.account,
      agent.tokensIn || agent.tokensOut ? tr('{0} tokens', [formatInt(agent.tokensIn + agent.tokensOut)]) : '',
    ].filter(Boolean).join(' · ');
    return h('article', { class: 'ui-executor-plant__session' },
      h('strong', { text: agent.name }), h('span', { text: data }),
      h('div', { class: 'ui-executor-plant__actions' }, ...actions.map(action => machine.online
        ? h('a', { class: 'ui-btn ui-btn--sm', text: label(action), attrs: {
          href: executorSessionUrl(target, action), target: '_blank', rel: 'noopener noreferrer',
        } })
        : h('button', { type: 'button', class: 'ui-btn ui-btn--sm', text: label(action), attrs: { disabled: true } }))));
  }
}
