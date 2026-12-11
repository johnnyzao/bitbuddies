import { tr } from '../../../shared/i18n';
import type { MessageSettings } from '../../../shared/messages';
import type { AgentInfo, Provider } from '../../../shared/types';
import { h, iconButton, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { ChatEffort, effortLabel } from './project-effort';
import { PROVIDER_NAME, providerOf } from './provider';
import { createChatEngineMark } from './usage-portrait';

type Model = { id: string; label: string; levels: string[] };
export type ChatModelCatalog = {
  models?: Model[];
  model?: string;
  default?: string | null;
};
type Options = { catalog?: ChatModelCatalog; checked: number; selection: MessageSettings; sessionModel?: string };

export function resolveChatOptions(catalog: ChatModelCatalog | undefined, requested: MessageSettings, sessionModel?: string) {
  const models = catalog?.models ?? [];
  const find = (value: string | undefined) => models.find(({ id, label }) => id === value || label === value);
  const engineModel = find(catalog?.model);
  const inherited = find(sessionModel) ?? engineModel;
  const explicit = models.find(({ id }) => id === requested.model);
  const model = explicit ?? inherited;
  const effort = model?.levels.find(level => level === requested.effort);
  const fallback = !explicit && (!engineModel || engineModel === inherited)
    ? model?.levels.find(level => level === catalog?.default) : undefined;
  const settings = explicit || effort ? { model: model?.id, effort } : undefined;
  return { inherited, explicit, model, effort, fallback, settings };
}

export class ChatModelControls {
  private readonly model: HTMLSelectElement;
  private readonly effort: ChatEffort;
  private readonly mark = h('span', { class: 'ui-chat__model-mark' });
  private readonly label = h('span', { class: 'ui-chat__model-label' });
  private readonly providerLabel = h('small', { class: 'chat-options__engine' });
  private readonly readOnly = h('span', { class: 'ui-chat__model-current' });
  private readonly trigger = h('button', { type: 'button', class: 'ui-chat__model-trigger bb-press',
    attrs: { 'aria-label': tr('Model and effort'), 'aria-expanded': 'false' } },
  this.label, h('span', { class: 'bb-choice__chevron', attrs: { 'aria-hidden': 'true' } }));
  private readonly panel: HTMLElement;
  private readonly hint = h('p', { class: 'chat-options__hint', hidden: true });
  readonly el: HTMLElement;
  private readonly options = new Map<string, Options>();
  private agent = '';
  private provider?: Provider;
  private sessionModel?: string;

  constructor(id = 'chat', private readonly load?: (project: string) => Promise<ChatModelCatalog | undefined>,
    private readonly config: { mode?: 'launch'; signal?: AbortSignal } = {}) {
    const modelId = id + '-model-choices';
    this.model = h('select', { attrs: { id: modelId }, on: { change: () => this.updateModel() } });
    this.effort = new ChatEffort(value => {
      const options = this.options.get(this.agent);
      if (!options) return;
      options.selection.effort = value;
      this.paintLabel();
    }, config.signal);
    const heading = h('h2', { text: tr('Model and effort'), attrs: { id: id + '-options-title' } });
    const close = iconButton(ICONS.close, tr('Close'), () => this.dismiss(true), 'ui-icon-btn--sm');
    this.panel = h('section', { class: 'chat-options', hidden: true, attrs: {
      id: id + '-options', popover: 'manual', 'aria-labelledby': heading.id,
    } },
    h('header', { class: 'chat-options__head' }, h('div', {}, this.providerLabel, heading), close),
    h('div', { class: 'chat-options__model' }, h('label', { text: tr('Model'), attrs: { for: modelId } }), this.model),
    this.effort.el, this.hint);
    this.trigger.setAttribute('aria-controls', this.panel.id);
    this.el = h('div', { class: 'ui-chat__model-controls', hidden: true }, this.mark, this.readOnly, this.trigger, this.panel);
    this.trigger.addEventListener('click', () => {
      if (this.dismiss(true)) return;
      setHidden(this.panel, false);
      this.panel.showPopover();
      this.trigger.setAttribute('aria-expanded', 'true');
      this.place();
      this.effort.wake();
      this.model.focus({ preventScroll: true });
    });
    this.panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (CSS.supports('selector(select:open)') && this.model.matches(':open')) return;
      if (this.dismiss(true)) { event.stopPropagation(); event.preventDefault(); }
    });
    this.el.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && this.el.contains(event.relatedTarget)) return;
      queueMicrotask(() => { if (!this.el.contains(document.activeElement)) this.dismiss(); });
    });
    const signal = config.signal;
    document.addEventListener('pointerdown', event => {
      if (event.target instanceof Node && !this.el.contains(event.target)) this.dismiss();
    }, { signal });
    window.addEventListener('resize', () => this.place(), { signal });
    window.addEventListener('scroll', () => this.place(), { signal, capture: true });
    signal?.addEventListener('abort', () => this.dismiss(), { once: true });
  }

  sync(recipient: AgentInfo | undefined, editable: boolean): void {
    this.syncKey(recipient && providerOf(recipient), editable ? recipient?.id : undefined, recipient?.model);
  }

  syncKey(provider?: Provider, key?: string, model?: string): void {
    const agent = key ?? '';
    const modelChanged = this.sessionModel !== model;
    const identityChanged = this.provider !== provider || modelChanged;
    if (this.provider !== provider) this.mark.replaceChildren(...(provider ? [createChatEngineMark(provider)] : []));
    this.provider = provider;
    this.sessionModel = model;
    setHidden(this.el, !provider);
    const options = this.options.get(agent) ?? { checked: 0, selection: {} };
    if (agent) {
      options.sessionModel = model;
      this.options.set(agent, options);
    }
    if (agent !== this.agent) {
      this.dismiss();
      this.agent = agent;
      this.paint();
    } else if (identityChanged) this.paint();
    if (!agent) return;
    const staleMs = modelChanged ? 2_000 : options.catalog ? 120_000 : 20_000;
    if (Date.now() - options.checked < staleMs) return;
    options.checked = Date.now();
    const request = this.load?.(agent) ?? fetch('/api/messages/' + encodeURIComponent(agent) + '/turn-options',
      { cache: 'no-store', signal: AbortSignal.timeout(14_000) })
      .then(response => response.ok ? response.json() as Promise<ChatModelCatalog> : response.status === 404 ? undefined : options.catalog);
    void request.then(catalog => {
      options.catalog = catalog;
      if (this.agent === agent) this.paint();
    }).catch(() => {});
  }

  dismiss(restoreFocus = false): boolean {
    if (this.panel.hidden) return false;
    this.effort.sleep();
    this.panel.hidePopover();
    setHidden(this.panel, true);
    this.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) this.trigger.focus({ preventScroll: true });
    return true;
  }

  selection(agent: string): MessageSettings | undefined {
    const options = this.options.get(agent);
    return options && resolveChatOptions(options.catalog, options.selection, options.sessionModel).settings;
  }

  private updateModel(): void {
    const options = this.options.get(this.agent);
    if (!options) return;
    if (this.effort.el.contains(document.activeElement)) this.model.focus({ preventScroll: true });
    options.selection = { model: this.model.value || undefined };
    this.paint();
  }

  private paint(): void {
    const options = this.options.get(this.agent);
    const catalog = options?.catalog;
    const models = catalog?.models ?? [];
    if (!models.length || !options) {
      this.dismiss();
      setHidden(this.trigger, true);
      setHidden(this.readOnly, false);
      this.paintLabel();
      return;
    }
    setHidden(this.trigger, false);
    setHidden(this.readOnly, true);
    const { inherited, explicit, model, effort, fallback } = resolveChatOptions(catalog, options.selection, this.sessionModel);
    options.selection = { model: explicit?.id, effort };
    const launch = this.config.mode === 'launch';
    const inheritedModel = launch ? tr('Use engine model') : tr('Use session model');
    const inheritedEffort = launch || explicit ? tr('Use engine effort') : tr('Use session effort');
    const choices = [new Option(inherited?.label ? inheritedModel + ' · ' + inherited.label : inheritedModel, ''),
      ...models.map(({ id, label }) => new Option(label, id))];
    this.model.replaceChildren(...choices);
    this.model.value = explicit?.id ?? '';
    this.effort.sync(model?.levels ?? [], effort, fallback, inheritedEffort);
    setHidden(this.hint, !!model?.levels.length);
    setText(this.hint, model ? tr('This model has no selectable effort levels.') : tr('Choose a model to see its effort levels.'));
    this.paintLabel();
    this.place();
  }

  private paintLabel(): void {
    const options = this.options.get(this.agent);
    const resolved = resolveChatOptions(options?.catalog, options?.selection ?? {}, this.sessionModel);
    const engine = this.provider && PROVIDER_NAME[this.provider];
    const model = resolved.model?.label ?? options?.catalog?.model ?? this.sessionModel ?? engine ?? tr('Use session model');
    const effort = resolved.effort ?? resolved.fallback;
    setText(this.providerLabel, engine ?? '');
    setText(this.label, effort ? [model, effortLabel(effort)].join(' · ') : model);
    setText(this.readOnly, model);
  }

  private place(): void {
    if (this.panel.hidden) return;
    const anchor = this.trigger.getBoundingClientRect();
    if (!anchor.width || !anchor.height) { this.dismiss(); return; }
    const { offsetWidth: width, offsetHeight: height } = this.panel;
    const above = anchor.top - height - 7;
    const below = anchor.bottom + 7;
    const top = above >= 8 ? above : below + height <= innerHeight - 8 ? below : 8;
    this.panel.style.left = `${Math.max(8, Math.min(document.documentElement.clientWidth - width - 8, anchor.left))}px`;
    this.panel.style.top = `${top}px`;
  }
}
