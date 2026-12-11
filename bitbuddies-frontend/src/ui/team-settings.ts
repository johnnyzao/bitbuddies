import { tr } from '../../../shared/i18n';
import type { Provider } from '../../../shared/types';
import { bitbuddiesAppearance } from '../art/character/cast';
import { drawProfilePortraitFrame } from '../art/office-portraits';
import {
  TEAM_ENGINES, TEAM_FIXED_CATALOGS, TEAM_ROLES, readCodexTeam, readCodexTeamModels, readTeam, withTeamChoice, writeTeam,
  type TeamChoice, type TeamRole, type TeamSettings,
} from '../net/team';
import type { ChatModelCatalog } from './chat-model-controls';
import { iconPixels } from './circuit-icons';
import { attachScrollbar, attachSegmentedMotion, styleNativeSelect } from './component-motion';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { PopupShell } from './popup-shell';
import { ChatEffort, effortLabel } from './project-effort';
import { PROVIDER_NAME } from './provider';
import { createChatEngineMark } from './usage-portrait';
import './team-settings.css';

const modelName = (id: string) => id.replace(/^gpt-(\d+(?:\.\d+)?)-(.+)$/i, (_, version, name: string) =>
  'GPT-' + version + '-' + name.charAt(0).toUpperCase() + name.slice(1));
const titles: Record<TeamRole, string> = { explorer: 'Explorer', researcher: 'Researcher', worker: 'Worker', architect: 'Architect' };
const roleGlyphs = { explorer: 'search', researcher: 'read', worker: 'edit', architect: 'delegate' } as const;
const roleDescriptions = () => ({
  explorer: tr('Explores code'), researcher: tr('Checks sources'),
  worker: tr('Implements tasks'), architect: tr('Reviews decisions'),
});

function roleMark(role: TeamRole): HTMLCanvasElement {
  const canvas = h('canvas', { attrs: { width: 16, height: 16, 'aria-hidden': 'true' } });
  const ctx = canvas.getContext('2d');
  if (ctx) iconPixels('activity', roleGlyphs[role]).forEach((value, i) => {
    if (value) { ctx.fillStyle = value; ctx.fillRect(i % 16, Math.floor(i / 16), 1, 1); }
  });
  return canvas;
}

function portrait(seed: number): HTMLElement {
  const canvas = h('canvas', { attrs: { width: 32, height: 32, 'aria-hidden': 'true' } });
  drawProfilePortraitFrame(canvas, bitbuddiesAppearance(seed), 0);
  return h('span', { class: 'ui-team__portrait' }, canvas);
}

type Catalog = NonNullable<ChatModelCatalog['models']>;
type Edit = { provider: Provider; role: TeamRole; button: HTMLButtonElement };

export class TeamSettingsDialog {
  readonly el: HTMLDialogElement;
  private readonly editor: HTMLDialogElement;
  private readonly shell: PopupShell;
  private readonly editorShell: PopupShell;
  private readonly editorModel = h('select', { attrs: { id: 'ui-team-model' } });
  private readonly editorLabel = h('small', { class: 'chat-options__engine' });
  private readonly editorNotice = h('p', { class: 'ui-set__hint', attrs: { role: 'status' } });
  private readonly effort: ChatEffort;
  private readonly editorSave = h('button', { type: 'button', class: 'ui-btn ui-btn--primary', text: tr('Apply'),
    on: { click: () => this.updateChoice() } });
  private readonly save = h('button', { type: 'button', class: 'ui-btn ui-btn--primary', text: tr('Save'),
    on: { click: () => void this.persist() } });
  private readonly import = h('button', { type: 'button', class: 'ui-btn', text: tr('Import from Codex'),
    on: { click: () => void this.importCodex() } });
  private readonly matrix = h('table', { class: 'ui-team__matrix' });
  private readonly status = h('p', { class: 'ui-set__hint', attrs: { role: 'status', 'aria-live': 'polite' } });
  private readonly policyHelp = h('p', { class: 'ui-set__hint' });
  private readonly auto = h('button', { class: 'ui-seg__opt', role: 'radio', type: 'button', text: tr('Automatic'),
    on: { click: () => this.policy('auto') } });
  private readonly manual = h('button', { class: 'ui-seg__opt', role: 'radio', type: 'button', text: tr('On request'),
    on: { click: () => this.policy('manual') } });
  private readonly syncPolicy: () => void;
  private readonly canvasModels: Partial<Record<Provider, Catalog>> = { ...TEAM_FIXED_CATALOGS };
  private draft?: TeamSettings;
  private saved?: TeamSettings;
  private openEdit?: Edit;
  private editorEffort?: string;
  private pending = false;
  private generation = 0;
  private anchor?: HTMLButtonElement;

  constructor(root: HTMLElement, private readonly signal?: AbortSignal) {
    const policyLabel = tr('When to delegate');
    const controls = h('div', { class: 'ui-seg', role: 'radiogroup', attrs: { 'aria-label': policyLabel } }, this.auto, this.manual);
    this.syncPolicy = attachSegmentedMotion(controls, signal);
    const hero = h('div', { class: 'ui-team__hero' },
      h('div', {}, h('p', { class: 'ui-team__eyebrow', text: tr('Personal profile') }),
        h('h3', { text: tr('My team') }),
        h('p', { class: 'ui-set__hint', text: tr('Choose who joins your new sessions and which model each role uses.') })),
      h('div', { class: 'ui-team__portraits', attrs: { 'aria-hidden': 'true' } }, ...[1, 6, 2, 5].map(portrait)));
    const body = h('div', { class: 'ui-team__content' }, hero,
      h('section', { class: 'ui-set-group ui-team__box' },
        h('header', { class: 'ui-team__section-head' }, h('h3', { text: tr('Roles and models') }), this.import), this.matrix,
        h('p', { class: 'ui-set__hint', text: tr('An unassigned role does not change the engine’s native defaults.') })),
      h('section', { class: 'ui-set-group ui-team__box' }, h('h3', { text: policyLabel }), controls, this.policyHelp,
        h('p', { class: 'ui-set__hint', text: tr('Subagents appear under the main session in the Bit Circuit.') })));
    const scroll = attachScrollbar(body, tr('My team'), signal);
    const close = iconButton(ICONS.close, tr('Close'), () => this.shell.close(), 'ui-icon-btn--sm');
    this.el = h('dialog', { class: 'ui-dialog ui-team', attrs: { id: 'ui-team-settings', 'aria-labelledby': 'ui-team-title' } },
      h('header', { class: 'ui-dialog__head' },
        h('h2', { text: tr('My team'), attrs: { id: 'ui-team-title' } }), close),
      scroll.el, h('footer', { class: 'ui-team__footer' }, this.status, this.save));
    this.shell = new PopupShell(this.el, () => this.shell.close());
    this.effort = new ChatEffort(value => { this.editorEffort = value; }, signal);
    styleNativeSelect(this.editorModel);
    this.editorModel.addEventListener('change', () => { this.editorEffort = undefined; this.syncEditorEffort(); });
    const heading = h('h2', { text: tr('Model and effort'), attrs: { id: 'ui-team-editor-title' } });
    const editorClose = iconButton(ICONS.close, tr('Close'), () => this.editorShell.close(), 'ui-icon-btn--sm');
    this.editor = h('dialog', { class: 'ui-dialog ui-team-editor', attrs: { 'aria-labelledby': heading.id } },
      h('header', { class: 'ui-dialog__head' }, h('div', {}, this.editorLabel, heading), editorClose),
      h('div', { class: 'ui-team-editor__body' },
        h('div', { class: 'chat-options__model' }, h('label', { text: tr('Model'), attrs: { for: this.editorModel.id } }), this.editorModel),
        this.effort.el, this.editorNotice),
      h('footer', { class: 'ui-team__footer' }, this.editorSave));
    this.editorShell = new PopupShell(this.editor, () => this.editorShell.close());
    this.editor.addEventListener('close', () => {
      this.effort.sleep();
      this.openEdit?.button.focus({ preventScroll: true });
      this.openEdit = undefined;
    });
    this.el.addEventListener('close', () => {
      this.generation++;
      this.pending = false;
      this.editorShell.close(true);
      this.anchor?.focus({ preventScroll: true });
    });
    signal?.addEventListener('abort', () => { this.editorShell.close(true); this.shell.close(true); }, { once: true });
    root.append(this.el, this.editor);
  }

  open(anchor: HTMLButtonElement): void {
    this.anchor = anchor;
    this.draft = this.saved = undefined;
    this.pending = true;
    setText(this.status, tr('Loading team settings…'));
    this.shell.show();
    this.render();
    const generation = ++this.generation;
    void readTeam().then(team => {
      if (this.generation !== generation) return;
      this.draft = this.saved = team;
      setText(this.status, '');
    }).catch(() => {
      if (this.generation === generation) setText(this.status, tr('Could not load team settings.'));
    }).finally(() => {
      if (this.generation !== generation) return;
      this.pending = false;
      this.render();
    });
  }

  private label(provider: Provider, choice?: TeamChoice): string {
    if (!choice) return tr('Not assigned');
    const label = this.canvasModels[provider]?.find(model => model.id === choice.model)?.label ?? modelName(choice.model);
    return choice.effort ? label + ' · ' + effortLabel(choice.effort) : label;
  }

  private render(): void {
    const descriptions = roleDescriptions();
    this.save.disabled = this.pending || !this.draft || this.draft === this.saved;
    this.import.disabled = this.pending || !this.draft;
    this.auto.disabled = this.manual.disabled = this.pending || !this.draft;
    setAttr(this.auto, 'aria-checked', String(this.draft?.policy !== 'manual'));
    setAttr(this.manual, 'aria-checked', String(this.draft?.policy === 'manual'));
    setText(this.policyHelp, this.draft?.policy === 'manual'
      ? tr('Ask for a subagent when you want to delegate.')
      : tr('The main agent delegates independent work and handles small tasks itself.'));
    this.syncPolicy();
    if (this.draft) this.matrix.replaceChildren(
      h('thead', {}, h('tr', {}, h('th', { text: tr('Role'), attrs: { scope: 'col' } }),
        ...TEAM_ENGINES.map(engine => h('th', { attrs: { scope: 'col' } },
          h('span', { class: 'ui-team__engine' }, createChatEngineMark(engine), PROVIDER_NAME[engine]))))),
      h('tbody', {}, ...TEAM_ROLES.map(role => h('tr', {},
        h('th', { attrs: { scope: 'row' } }, h('div', { class: 'ui-team__role' }, roleMark(role),
          h('span', {}, h('strong', { text: titles[role] }), h('small', { text: descriptions[role] })))),
        ...TEAM_ENGINES.map(provider => {
          const label = this.label(provider, this.draft?.mappings[provider]?.[role]);
          const button = h('button', { class: 'ui-btn bb-press ui-team__cell', type: 'button',
            attrs: { 'aria-haspopup': 'dialog', 'aria-label': [titles[role], PROVIDER_NAME[provider], label].join(' · ') },
            on: { click: () => void this.edit({ provider, role, button }) } },
          h('small', { class: 'ui-team__mobile-engine', text: PROVIDER_NAME[provider] }),
          h('span', { text: label }), h('span', { class: 'bb-choice__chevron', attrs: { 'aria-hidden': 'true' } }));
          button.disabled = this.pending;
          return h('td', {}, button);
        })))));
    else this.matrix.replaceChildren();
  }

  private policy(policy: TeamSettings['policy']): void {
    if (this.draft && this.draft.policy !== policy) {
      this.draft = { ...this.draft, policy };
      setText(this.status, tr('Unsaved changes'));
      this.save.disabled = this.pending;
      setAttr(this.auto, 'aria-checked', String(policy === 'auto'));
      setAttr(this.manual, 'aria-checked', String(policy === 'manual'));
      setText(this.policyHelp, policy === 'manual' ? tr('Ask for a subagent when you want to delegate.')
        : tr('The main agent delegates independent work and handles small tasks itself.'));
      this.syncPolicy();
    }
  }

  private async edit(edit: Edit): Promise<void> {
    if (!this.draft || this.pending) return;
    this.openEdit = edit;
    setText(this.editorLabel, [titles[edit.role], PROVIDER_NAME[edit.provider]].join(' · '));
    const choice = this.draft.mappings[edit.provider]?.[edit.role];
    this.editorEffort = choice?.effort;
    this.paintEditor(edit.provider, choice, !this.canvasModels[edit.provider]);
    this.editorShell.show();
    this.editorModel.focus({ preventScroll: true });
    this.effort.wake();
    if (edit.provider !== 'codex' || this.canvasModels.codex) return;
    try {
      this.canvasModels.codex = (await readCodexTeamModels()).models;
      if (this.openEdit === edit) this.paintEditor('codex', choice, false);
    } catch {
      if (this.openEdit === edit) this.paintEditor('codex', choice, false);
    }
  }

  private paintEditor(provider: Provider, choice: TeamChoice | undefined, waiting: boolean): void {
    const catalog = this.canvasModels[provider] ?? [];
    const options = [new Option(tr('Not assigned'), ''), ...catalog.map(model => new Option(model.label, model.id))];
    if (choice && !catalog.some(entry => entry.id === choice.model)) options.push(new Option(this.label(provider, choice), choice.model));
    this.editorModel.replaceChildren(...options);
    this.editorModel.value = choice?.model ?? '';
    this.editorModel.disabled = this.editorSave.disabled = waiting;
    setText(this.editorNotice, waiting ? tr('Loading models…') : catalog.length ? '' : tr('Could not load this engine’s models.'));
    this.syncEditorEffort();
  }

  private syncEditorEffort(): void {
    const catalog = this.openEdit && this.canvasModels[this.openEdit.provider];
    const model = catalog?.find(option => option.id === this.editorModel.value);
    this.effort.sync(model?.levels ?? [], this.editorEffort, undefined, tr('Use engine effort'));
    this.effort.wake();
  }

  private updateChoice(): void {
    const edit = this.openEdit;
    if (!edit || !this.draft || this.editorSave.disabled) return;
    const model = this.editorModel.value;
    const choice = model ? { model, ...(this.editorEffort ? { effort: this.editorEffort } : {}) } : undefined;
    this.draft = withTeamChoice(this.draft, edit.provider, edit.role, choice);
    edit.button.querySelector('span')!.textContent = this.label(edit.provider, choice);
    edit.button.setAttribute('aria-label', [titles[edit.role], PROVIDER_NAME[edit.provider], this.label(edit.provider, choice)].join(' · '));
    this.save.disabled = false;
    setText(this.status, tr('Unsaved changes'));
    this.editorShell.close();
  }

  private async persist(): Promise<void> {
    if (!this.draft || this.pending) return;
    const generation = this.generation;
    this.pending = true;
    this.render();
    try {
      const team = await writeTeam(this.draft);
      if (this.generation !== generation) return;
      this.saved = this.draft = team;
      setText(this.status, tr('Team saved for new sessions.'));
    } catch {
      if (this.generation === generation) setText(this.status, tr('Could not save team settings.'));
    } finally {
      if (this.generation === generation) { this.pending = false; this.render(); }
    }
  }

  private async importCodex(): Promise<void> {
    if (!this.draft || this.pending) return;
    const generation = this.generation;
    this.pending = true;
    this.render();
    try {
      const codex = await readCodexTeam();
      if (this.generation !== generation || !this.draft) return;
      this.draft = { ...this.draft, mappings: { ...this.draft.mappings, codex: { ...this.draft.mappings.codex, ...codex } } };
      setText(this.status, tr('Codex roles imported. Save to apply them.'));
    } catch {
      if (this.generation === generation) setText(this.status, tr('No compatible Codex team was found.'));
    } finally {
      if (this.generation === generation) { this.pending = false; this.render(); }
    }
  }
}
