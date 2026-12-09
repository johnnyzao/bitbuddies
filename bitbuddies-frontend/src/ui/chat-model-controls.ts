import { tr } from '../../../shared/i18n';
import type { MessageSettings } from '../../../shared/messages';
import type { AgentInfo, Provider } from '../../../shared/types';
import { ChoiceMenu } from './component-motion';
import { h, setHidden, setText } from './dom';
import { PROVIDER_NAME, providerOf } from './provider';
import { createChatEngineMark } from './usage-portrait';

export type ChatModelCatalog = {
  models?: { id: string; label: string; levels: string[] }[];
  model?: string;
  default?: string | null;
};
type Catalog = ChatModelCatalog;
type Options = { catalog?: Catalog; checked: number; selection: MessageSettings };

function effortLabel(level: string): string {
  switch (level) {
    case 'low': return tr('Low effort');
    case 'medium': return tr('Medium effort');
    case 'high': return tr('High effort');
    case 'xhigh': return tr('Extra high effort');
    case 'max': return tr('Maximum effort');
    case 'ultra': return tr('Ultra');
    default: return level;
  }
}

export class ChatModelControls {
  private readonly model: ChoiceMenu;
  private readonly effort: ChoiceMenu;
  private readonly mark = h('span', { class: 'ui-chat__model-mark' });
  private readonly label = h('span', { class: 'ui-chat__model-label' });
  private readonly readOnly = h('span', { class: 'ui-chat__model-current' });
  private readonly trigger = h('summary', { class: 'ui-chat__model-trigger bb-press', attrs: { 'aria-label': tr('Model and effort') } },
    this.label, h('span', { class: 'bb-choice__chevron', attrs: { 'aria-hidden': 'true' } }));
  private readonly picker: HTMLDetailsElement;
  readonly el: HTMLElement;
  private readonly options = new Map<string, Options>();
  private agent = '';
  private provider?: Provider;
  private sessionModel?: string;

  constructor(id = 'chat', private readonly load?: (project: string) => Promise<Catalog | undefined>) {
    this.model = new ChoiceMenu(`${id}-model-choices`, tr('Model'), [], value => this.selectModel(value), { placement: 'up' });
    this.effort = new ChoiceMenu(`${id}-effort-choices`, tr('Effort'), [], value => {
      const options = this.options.get(this.agent);
      if (options) {
        const model = options.selection.model ?? this.defaultModel(options)?.id;
        options.selection = model ? { model, effort: value || undefined } : {};
        this.paintLabel();
      }
    }, { placement: 'up' });
    this.picker = h('details', { class: 'ui-chat__model-picker', hidden: true }, this.trigger,
      h('div', { class: 'ui-chat__model-menu' }, this.model.el, this.effort.el));
    this.el = h('div', { class: 'ui-chat__model-controls', hidden: true }, this.mark, this.readOnly, this.picker);
    this.picker.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && this.picker.contains(event.relatedTarget)) return;
      queueMicrotask(() => { if (!this.picker.contains(document.activeElement)) this.picker.open = false; });
    });
    this.picker.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || !this.picker.open) return;
      this.picker.open = false;
      this.trigger.focus();
      event.preventDefault();
    });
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
    if (agent !== this.agent) {
      this.picker.open = false;
      this.model.close(false, true);
      this.effort.close(false, true);
      this.agent = agent;
      this.paint();
    } else if (identityChanged) this.paintLabel();
    if (!agent) return;
    const options = this.options.get(agent) ?? { checked: 0, selection: {} };
    const staleMs = modelChanged ? 2_000 : options.catalog ? 120_000 : 20_000;
    if (Date.now() - options.checked < staleMs) return;
    options.checked = Date.now();
    this.options.set(agent, options);
    const request = this.load?.(agent) ?? fetch('/api/messages/' + encodeURIComponent(agent) + '/turn-options',
      { cache: 'no-store', signal: AbortSignal.timeout(14_000) })
      .then(response => response.ok ? response.json() as Promise<Catalog> : response.status === 404 ? undefined : options.catalog);
    void request.then(catalog => {
        options.catalog = catalog;
        if (this.agent === agent) this.paint();
      }).catch(() => {});
  }

  dismiss(restoreFocus = false): boolean {
    if (!this.picker.open) return false;
    this.model.close(false, true);
    this.effort.close(false, true);
    this.picker.open = false;
    if (restoreFocus) this.trigger.focus({ preventScroll: true });
    return true;
  }

  selection(agent: string): MessageSettings | undefined {
    const options = this.options.get(agent);
    const settings = options?.catalog && options.selection;
    return settings && (settings.model || settings.effort) ? { ...settings } : undefined;
  }

  private selectModel(model: string): void {
    const options = this.options.get(this.agent);
    if (!options) return;
    options.selection = { model: model || undefined };
    this.paintEfforts(options);
    this.paintLabel();
  }

  private paint(): void {
    const options = this.options.get(this.agent);
    const catalog = options?.catalog;
    setHidden(this.picker, !catalog?.models?.length);
    setHidden(this.readOnly, !!catalog?.models?.length);
    if (!catalog || !options) { this.paintLabel(); return; }
    const models = catalog.models ?? [];
    if (options.selection.model && !models.some(model => model.id === options.selection.model)) options.selection = {};
    this.model.setOptions([{ value: '', label: tr('Use session model') }, ...models.map(({ id, label }) => ({ value: id, label }))],
      options.selection.model ?? '');
    setHidden(this.model.el, !models.length);
    this.paintEfforts(options);
    this.paintLabel();
  }

  private paintEfforts(options: Options): void {
    const selected = options.catalog?.models?.find(model => model.id === options.selection.model) ?? this.defaultModel(options);
    const levels = selected?.levels ?? [];
    if (options.selection.effort && !levels.includes(options.selection.effort)) options.selection.effort = undefined;
    this.effort.setOptions([{ value: '', label: tr('Use session effort') }, ...levels.map(level => ({ value: level, label: effortLabel(level) }))],
      options.selection.effort ?? '');
    setHidden(this.effort.el, !levels.length);
  }

  private paintLabel(): void {
    const options = this.options.get(this.agent);
    const model = options?.catalog?.models?.find(item => item.id === options.selection.model)?.label ?? options?.catalog?.model ?? this.sessionModel
      ?? (this.provider ? PROVIDER_NAME[this.provider] : tr('Use session model'));
    const effort = options?.selection.effort ?? (!options?.selection.model ? options?.catalog?.default : undefined);
    setText(this.label, effort ? [model, effortLabel(effort)].join(' · ') : model);
    setText(this.readOnly, model);
  }

  private defaultModel(options: Options) {
    const catalog = options.catalog;
    return catalog?.model ? catalog.models?.find(model => model.label === catalog.model || model.id === catalog.model) : undefined;
  }
}
