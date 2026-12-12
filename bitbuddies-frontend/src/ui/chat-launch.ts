import { tr } from '../../../shared/i18n';
import type { AccountInfo, Provider } from '../../../shared/types';
import { ChatOfficeConnection } from './chat-office-connection';
import { chatExecutor } from './chat-executor';
import { attachScrollbar, ChoiceMenu, type ChoiceOption } from './component-motion';
import type { UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { PROJECT_CENTER_ICON } from './office-menu-art';
import { PROVIDER_NAME, providerOf } from './provider';
import { readUsageCard } from './usage-card-model';
import { UsageCircuit } from './usage-circuit';
import { createChatEngineMark } from './usage-portrait';

const providers: readonly Provider[] = ['codex', 'claude', 'antigravity'];

export class ChatLaunchView {
  readonly el: HTMLElement;
  private readonly projects: ChoiceMenu;
  private readonly engineCards = new Map<Provider, { button: HTMLButtonElement; note: HTMLElement }>();
  private readonly quotas = new Map<string, { el: HTMLElement; title: HTMLElement; meter: UsageCircuit }>();
  private readonly quotaList = h('div', { class: 'ui-chat__monitor-body' });
  private readonly panel: HTMLElement;
  private readonly panelButton: HTMLButtonElement;
  private readonly connection: ChatOfficeConnection;
  private readonly note = h('p', { class: 'ui-chat-launch__note', text: tr('The agent appears in the office when you send.') });
  private readonly offlineNote = h('p', { class: 'ui-chat__offline-draft', hidden: true,
    text: tr('Your draft stays here. You can send it when the office reconnects.') });
  private readonly overlay = matchMedia('(max-width: 1000px)');
  private wideOpen = true;
  private narrowOpen = false;
  private projectKey = '';

  constructor(
    private readonly ctx: UiContext,
    composer: HTMLElement,
    feedback: HTMLElement,
    cleanup: HTMLElement,
    chooseProject: (project: string) => void,
    chooseEngine: (provider: Provider) => void,
    openOffice: () => void,
    openSessions: () => void,
  ) {
    this.connection = new ChatOfficeConnection(ctx);
    this.projects = new ChoiceMenu('new-chat-projects', tr('Project'), [], chooseProject);
    this.projects.el.classList.add('ui-chat-launch__projects');
    const cards = h('div', { class: 'ui-chat-launch__engines', role: 'group', attrs: { 'aria-label': tr('Session engine') } });
    for (const provider of providers) {
      const note = h('small');
      const button = h('button', { type: 'button', class: 'ui-chat-launch__engine bb-press',
        attrs: { 'aria-pressed': 'false' }, on: { click: () => chooseEngine(provider) } },
        createChatEngineMark(provider), h('strong', { text: PROVIDER_NAME[provider] }), note);
      this.engineCards.set(provider, { button, note });
      cards.append(button);
    }
    this.panelButton = iconButton(ICONS.sidebar, tr('Subscriptions'), () => this.togglePanel(!this.panelOpen, true));
    this.panelButton.setAttribute('aria-controls', 'chat-subscriptions');
    const close = iconButton(ICONS.close, tr('Close'), () => this.togglePanel(false, true));
    this.panel = h('aside', { class: 'ui-chat__monitor', attrs: { id: 'chat-subscriptions', 'aria-label': tr('Subscriptions') } },
      h('div', { class: 'ui-chat__monitor-head' }, h('h2', { text: tr('Subscriptions') }), close), attachScrollbar(this.quotaList, tr('Subscriptions'), ctx.signal).el);
    const officeGlyph = h('span', { class: 'ui-chat__link-icon', attrs: { 'aria-hidden': 'true' } });
    officeGlyph.innerHTML = ICONS.office;
    const label = tr('Open the office');
    const office = h('button', { type: 'button', class: 'ui-btn ui-btn--sm ui-chat__window-link bb-press', title: label,
      attrs: { 'aria-label': label }, on: { click: openOffice } }, officeGlyph, h('span', { text: label }));
    const sessions = iconButton(ICONS.sidebar, tr('Sessions'), openSessions, 'ui-chat-launch__sessions');
    const header = h('header', { class: 'ui-term__bar' }, sessions,
      h('div', { class: 'ui-chat__heading' }, h('h2', { text: tr('New chat') }),
        h('span', { class: 'ui-term__room', text: tr('A new agent joins the project room.') })),
      h('div', { class: 'ui-chat__window-actions' }, office), this.panelButton);
    const mark = h('img', { class: 'ui-chat-window__empty-mark', attrs: {
      src: import.meta.env.BASE_URL + 'assets/brand/bitbuddies/icon-192.png', width: '64', height: '64', alt: '',
    } });
    const folderGlyph = h('span', { class: 'ui-chat__link-icon ui-chat-launch__folder', attrs: { 'aria-hidden': 'true' } });
    folderGlyph.innerHTML = PROJECT_CENTER_ICON;
    const form = h('div', { class: 'ui-chat__composer ui-chat-launch__composer' },
      h('div', { class: 'ui-chat__composer-strip' }, h('span', { class: 'ui-chat-launch__project' }, folderGlyph, this.projects.el),
        chatExecutor(ctx.signal)), composer);
    const content = h('div', { class: 'ui-chat-launch__body' }, mark, h('h1', { text: tr('What shall we do?') }),
      h('p', { class: 'ui-chat-window__tag', text: tr('From bits to buddies.') }), cards, form, this.note, this.offlineNote, feedback, cleanup);
    this.el = h('section', { class: 'ui-term ui-chat-center is-window ui-chat-launch', hidden: true, attrs: { 'aria-label': tr('New chat') } },
      h('div', { class: 'ui-chat__workspace' }, h('div', { class: 'ui-chat__conversation' }, header, this.connection.el, content), this.panel));
    this.el.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.panelOpen && this.panel.contains(document.activeElement) && !event.defaultPrevented) {
        event.stopPropagation();
        this.togglePanel(false, true);
      }
    });
    this.overlay.addEventListener('change', () => this.syncPanel(), { signal: ctx.signal });
    this.syncPanel();
  }

  private get panelOpen(): boolean { return this.overlay.matches ? this.narrowOpen : this.wideOpen; }

  private togglePanel(open: boolean, focus: boolean): void {
    if (this.overlay.matches) this.narrowOpen = open;
    else this.wideOpen = open;
    this.syncPanel();
    if (focus) (open ? this.panel.querySelector('button') : this.panelButton)?.focus();
    this.ctx.invalidate();
  }

  private syncPanel(): void {
    setHidden(this.panel, !this.panelOpen);
    this.panelButton.setAttribute('aria-expanded', String(this.panelOpen));
    this.panelButton.classList.toggle('is-on', this.panelOpen);
  }

  render(options: ChoiceOption[], project: string, selected: Provider, available: (provider: Provider) => boolean, busy: boolean): void {
    const offline = this.connection.render(!this.el.hidden);
    setHidden(this.offlineNote, !offline);
    setHidden(this.note, offline || !project || !available(selected));
    const key = JSON.stringify(options);
    if (this.projectKey !== key) {
      this.projectKey = key;
      this.projects.setOptions(options, project);
    } else if (this.projects.value !== project) this.projects.setValue(project);
    this.projects.setDisabled(busy || !options.length);
    const accounts = this.ctx.store.snapshot?.accounts ?? [];
    for (const [provider, card] of this.engineCards) {
      const account = accounts.find(account => providerOf(account) === provider);
      card.button.setAttribute('aria-pressed', String(provider === selected));
      card.button.disabled = busy || !available(provider);
      const window = account?.usage?.fiveHour ?? account?.usage?.sevenDay;
      const plan = account?.plan;
      const used = window?.utilization;
      const detail = [plan, used === undefined ? undefined : tr('{0}% used', [Math.round(used)])].filter(Boolean).join(' · ');
      setText(card.note, detail || (!available(provider) ? tr('Unavailable') : ''));
    }
    if (this.panelOpen) this.renderQuotas(accounts);
  }

  private renderQuotas(accounts: AccountInfo[]): void {
    const sections = accounts.map(account => {
      let section = this.quotas.get(account.id);
      if (!section) {
        const title = h('h3');
        const meter = new UsageCircuit();
        section = { el: h('section', { class: 'ui-chat__monitor-section' }, title, meter.el), title, meter };
        this.quotas.set(account.id, section);
      }
      const usage = readUsageCard(account, this.ctx.now());
      setText(section.title, [...new Set([PROVIDER_NAME[providerOf(account)], account.plan || usage.name])].join(' · '));
      section.meter.update(usage.five.view, usage.week.view, usage.five.resetLabel, usage.week.resetLabel, usage.primaryGroupLabel, usage.groups);
      return section.el;
    });
    if (sections.length !== this.quotaList.children.length || sections.some((el, i) => el !== this.quotaList.children[i])) {
      this.quotaList.replaceChildren(...sections);
    }
  }
}
