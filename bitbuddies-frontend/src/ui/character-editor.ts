import './character-editor.css';
import { NAME_MAX } from '../../../shared/appearance';
import { suggestCharacterName } from '../../../shared/bitbuddies-names';
import type { AgentInfo } from '../../../shared/types';
import { bitbuddiesAppearance } from '../art/character/cast';
import type { Appearance } from '../art/api';
import { AppearanceFields } from './appearance-fields';
import { changedParts } from './character-model';
import { CharacterEditLease } from './character-edit-lease';
import { characterEditorReading } from './character-editor-reading';
import type { UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { access } from '../net/access';
import { tr } from '../../../shared/i18n';

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export class CharacterEditor {
  /** "Edit character" pencil next to the name at the top of the drawer. */
  readonly button: HTMLButtonElement;
  /** Editor panel (hidden while not editing). */
  readonly el: HTMLElement;
  private agentId = '';
  private readonly edit = new CharacterEditLease();
  private seed = 0;
  private look: 'f' | 'm' = 'f';
  /** Appearance drawn by seed (no parts): whatever does not change does not go in `parts`. */
  private base: Appearance | null = null;
  private readonly fields = new AppearanceFields();
  private readonly nameInput: HTMLInputElement;
  private readonly error: HTMLElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(private ctx: UiContext) {
    this.button = iconButton(ICONS.pencil, tr("Edit character"), () => (this.edit.open ? this.cancel() : this.start()), 'ui-icon-btn--sm ui-char-edit');
    setAttr(this.button, 'aria-expanded', 'false');
    this.button.hidden = true;

    this.nameInput = h('input', { class: 'ui-char__name', type: 'text', attrs: { maxlength: NAME_MAX, autocomplete: 'off', spellcheck: 'false' } });
    const roll = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr("Randomize appearance"), title: tr("Generate a new look. This replaces the parts picked so far."), on: { click: () => this.roll() } });
    const rollName = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr("Randomize name"), on: { click: () => this.rollName() } });
    this.error = h('p', { class: 'ui-char__error', role: 'alert', hidden: true, attrs: { id: 'ui-char-feedback' } });
    this.saveBtn = h('button', { class: 'ui-btn ui-btn--primary', type: 'button', text: tr("Save"), on: { click: () => void this.save() } });
    const cancel = h('button', { class: 'ui-btn', type: 'button', text: tr("Cancel"), on: { click: () => this.cancel() } });
    this.resetBtn = h('button', { class: 'ui-link-btn ui-char__reset', type: 'button', text: tr("Back to random"), on: { click: () => void this.reset() } });
    this.el = h(
      'section',
      { class: 'ui-char', hidden: true, attrs: { 'aria-label': tr("Edit character") }, on: { keydown: (ev) => this.onKey(ev) } },
      h(
        'div',
        { class: 'ui-char__top' },
        this.fields.preview,
        h('div', { class: 'ui-char__head' },
          h('label', { class: 'ui-char__label' }, h('span', { text: tr("Name") }), h('span', { class: 'bb-field' }, this.nameInput)),
          h('div', { class: 'ui-char__buttons' }, rollName, roll)),
      ),
      h('p', { class: 'ui-muted ui-small', text: tr("This character is saved for the project room and will be used when the next session enters it.") }),
      this.fields.groups,
      this.error,
      h('div', { class: 'ui-char__actions' }, this.saveBtn, cancel, this.resetBtn),
    );
  }

  /** Another agent in the drawer: Discards the ongoing edition. */
  open(id: string): void {
    if (id !== this.agentId) this.close();
    this.agentId = id;
  }

  render(a: AgentInfo, live: boolean): void {
    const state = this.reading(a, live);
    this.button.hidden = state !== 'editable';
    if (!this.edit.open) return;
    switch (state) {
      case 'editable':
        this.resetBtn.hidden = !a.custom && !this.edit.confirmingReset;
        break;
      case 'departed':
        this.ctx.announce(tr("The agent left the office."));
        this.close();
        break;
      case 'read-only':
        this.close();
        break;
    }
  }

  private reading(agent: AgentInfo, live: boolean) {
    const { snapshot, replaying, mock } = this.ctx.store;
    return characterEditorReading(agent, {
      terminal: snapshot?.meta.terminal === true, replaying, mock, live, local: access().local,
    });
  }

  private start(): void {
    const a = this.ctx.agent(this.agentId);
    if (!a) return;
    this.edit.openDraft();
    this.seed = a.seed;
    this.look = a.look;
    this.base = bitbuddiesAppearance(a.seed, { look: a.look });
    this.nameInput.value = a.name;
    setText(this.resetBtn, tr("Back to random"));
    setHidden(this.resetBtn, !a.custom);
    this.showError(null);
    this.showEditor(true);
    this.fields.set({ ...this.base, ...a.parts });
    this.nameInput.focus();
    this.nameInput.select();
  }

  /** Close the editor and discard the draft (also when the drawer closes or leaves the agent). */
  close(): void {
    if (this.edit.open) {
      this.edit.discard();
      this.showEditor(false);
      this.saveBtn.disabled = false;
    }
  }

  private showEditor(visible: boolean): void {
    setHidden(this.el, !visible);
    setAttr(this.button, 'aria-expanded', String(visible));
  }

  private cancel(): void {
    this.leaveDraft();
  }

  private leaveDraft(notice?: string): void {
    this.close();
    this.button.focus({ preventScroll: true });
    if (notice) this.ctx.announce(notice);
  }

  private roll(): void {
    this.seed = randomSeed();
    this.base = bitbuddiesAppearance(this.seed, { look: this.look });
    this.fields.set({ ...this.base });
  }

  private rollName(): void {
    if (this.edit.busy) return;
    const agents = this.ctx.store.snapshot?.agents ?? [];
    const name = suggestCharacterName(this.look, [this.nameInput.value, ...agents.map(agent => agent.name)]);
    if (!name) return this.showError(tr("There are no more names to suggest."));
    this.nameInput.value = name;
    this.showError(null);
    this.ctx.announce(tr("Suggested name: {0}.", [name]));
  }

  private async save(): Promise<void> {
    const appearance = this.fields.value;
    if (this.edit.busy || !this.base || !appearance) return;
    const name = this.nameInput.value.trim();
    if (name.length === 0) return this.showError(tr("Give the character a name."));
    const data = { name, seed: this.seed, parts: changedParts(this.base, appearance) };
    const submission = this.edit.submit();
    if (!submission) return;
    this.saveBtn.disabled = true;
    const note = await this.ctx.store.saveCharacter(this.agentId, data);
    this.finishEdit(submission, note, tr("Character saved: {0}.", [name]));
  }

  private async reset(): Promise<void> {
    const next = this.edit.askReset();
    if (next === 'prompt') {
      setText(this.resetBtn, tr("Confirm: back to random"));
      return;
    }
    if (next !== 'confirm') return;
    const submission = this.edit.submit();
    if (!submission) return;
    const note = await this.ctx.store.resetCharacter(this.agentId);
    this.finishEdit(submission, note, tr("The office will use the default look for this session."));
  }

  private finishEdit(submission: object, note: string | undefined, success: string): void {
    if (!this.edit.resolve(submission)) return;
    this.saveBtn.disabled = false;
    if (note) {
      this.showError(note);
      return;
    }
    this.leaveDraft(success);
  }

  private showError(message: string | null): void {
    const show = message !== null && message.length > 0;
    this.error.hidden = !show;
    setText(this.error, show ? message : '');
    setAttr(this.nameInput, 'aria-describedby', show ? 'ui-char-feedback' : null);
    if (show) this.nameInput.focus({ preventScroll: true });
  }

  private onKey(ev: KeyboardEvent): void {
    switch (ev.key) {
      case 'Enter':
        if (ev.target !== this.nameInput) break;
        ev.preventDefault();
        void this.save();
        break;
      case 'Escape':
        ev.stopPropagation();
        this.cancel();
        break;
    }
  }
}
