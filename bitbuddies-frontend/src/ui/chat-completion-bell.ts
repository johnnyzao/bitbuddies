import { tr } from '../../../shared/i18n';
import type { AgentInfo } from '../../../shared/types';
import { createAvatar } from './avatar';
import { ChatCompletions } from './chat-completion-model';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom';
import { pixelIcon } from './icons';
import './chat-completion-bell.css';

const storage = 'bitbuddies.chat-completion-bell';
type Mode = 'off' | 'silent' | 'sound';
const glyph = pixelIcon([
  '................', '.......##.......', '......####......', '.....##..##.....',
  '....##....##....', '....#......#....', '....#......#....', '....#......#....',
  '....#......#....', '...##......##...', '..##........##..', '..############..',
  '.......##.......', '.......##.......', '................', '................',
], undefined, 'ui-px-icon', 1);

function storedMode(): Mode {
  try {
    const value = localStorage.getItem(storage);
    if (value === 'silent' || value === 'sound') return value;
  } catch { /* The preference still works for this page. */ }
  return 'off';
}

export class ChatCompletionBell {
  private readonly completions = new ChatCompletions();
  private mode = storedMode();
  private readonly count = h('span', { class: 'ui-chat-bell__count', hidden: true, attrs: { 'aria-hidden': 'true' } });
  private readonly button = iconButton(glyph, tr('Completion alerts'), () => this.toggle(Boolean(this.panel.hidden)), 'ui-chat-bell__button');
  private readonly enabled = h('input', { type: 'checkbox', on: { change: () => this.setMode(this.enabled.checked ? 'silent' : 'off') } });
  private readonly sound = h('input', { type: 'checkbox', on: { change: () => this.setMode(this.sound.checked ? 'sound' : 'silent') } });
  private readonly list = h('ul', { class: 'ui-chat-bell__list' });
  private readonly empty = h('p', { text: tr('No completed replies are waiting.') });
  private readonly panel = h('section', { class: 'ui-chat-bell__panel', hidden: true,
    attrs: { id: 'chat-completion-alerts', 'aria-label': tr('Completion alerts') } },
    h('h2', { text: tr('Completion alerts') }),
    h('label', {}, this.enabled, tr('Enable completion alerts')),
    h('label', {}, this.sound, tr('Play the office alert sound')),
    this.empty, this.list);
  readonly el = h('div', { class: 'ui-chat-bell' }, this.button, this.panel);
  private unread: AgentInfo[] = [];
  private shape = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly open: (id: string) => void,
    private readonly announce: (message: string) => void,
    private readonly play?: () => void,
    signal?: AbortSignal,
  ) {
    this.button.append(this.count);
    this.button.setAttribute('aria-controls', this.panel.id);
    this.button.setAttribute('aria-expanded', 'false');
    this.sync();
    this.el.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || this.panel.hidden) return;
      event.stopPropagation();
      this.toggle(false);
      this.button.focus();
    });
    document.addEventListener('pointerdown', event => {
      if (event.target instanceof Node && !this.el.contains(event.target) && !this.panel.hidden) this.toggle(false);
    }, { signal });
  }

  close(): void { this.toggle(false); }

  render(agents: readonly AgentInfo[], hiddenAccounts: readonly string[]): void {
    const { unread, newReplies } = this.completions.update(agents, hiddenAccounts);
    this.unread = unread;
    this.sync();
    if (newReplies && this.mode !== 'off') {
      this.announce(tr('A completed reply is waiting in the chat.'));
      if (this.mode === 'sound') this.play?.();
    }
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    try { localStorage.setItem(storage, mode); } catch { /* The preference still works for this page. */ }
    this.sync();
  }

  private toggle(open: boolean): void {
    setHidden(this.panel, !open);
    setAttr(this.button, 'aria-expanded', String(open));
    if (open) this.sync();
  }

  private sync(): void {
    const active = this.mode !== 'off' && this.unread.length > 0;
    this.enabled.checked = this.mode !== 'off';
    this.sound.disabled = !this.enabled.checked || !this.play;
    this.sound.checked = this.mode === 'sound';
    this.button.classList.toggle('has-unread', active);
    this.root.classList.toggle('has-unread-chat-completions', active);
    setText(this.count, String(this.unread.length));
    setHidden(this.count, !active);
    const title = active ? tr('Completion alerts ({0})', [this.unread.length]) : tr('Completion alerts');
    setAttr(this.button, 'aria-label', title);
    setTitle(this.button, title);
    if (this.panel.hidden) return;

    setHidden(this.empty, this.unread.length > 0);
    const shape = JSON.stringify(this.unread.map(agent => [agent.id, agent.title, agent.name]));
    if (shape === this.shape) return;
    this.shape = shape;
    this.list.replaceChildren(...this.unread.map(agent => h('li', {}, h('button', {
      class: 'ui-chat-bell__row ui-chat-window__row', type: 'button',
      on: { click: () => { this.toggle(false); this.button.focus(); this.open(agent.id); } },
    }, createAvatar(agent, 'sm'), h('span', { class: 'ui-chat-window__text' },
      h('strong', { class: 'ui-chat-window__title', text: agent.title?.trim() || agent.name }),
      agent.title?.trim() ? h('small', { class: 'ui-chat-window__meta', text: agent.name }) : null)))));
  }
}
