// Character pieces (skin, hair and style, eyes, clothing, pants, shoe, accessory, beard) with body preview
// whole: the character editor's core, used in the agent's drawer ( character-editor.ts ) and in the BitBuddies character
// World ( world/settings-world.ts ). Those who use it keep their name, save it and decide what to send; here only the appearance is chosen.
import type { PartKey } from '../../../shared/appearance';
import { editorConflict, editorOptions, fitToOptions } from '../art/character/editor-palette';
import { officeCharacterSprite } from '../art/office-portraits';
import type { Appearance } from '../art/api';
import { EDITOR_GROUPS, rowVisible, styleLabel, type EditorRow } from './character-model';
import { h } from './dom';
import { tr } from '../../../shared/i18n';

/** Pixels screen by character pixel in advance. */
const PREVIEW_SCALE = 4;
const radioDirections = new Map([['ArrowLeft', -1], ['ArrowUp', -1], ['ArrowRight', 1], ['ArrowDown', 1]]);

export class AppearanceFields {
  /** Forecast of whole body (scans). */
  readonly preview: HTMLCanvasElement;
  /** Groups of pieces (skin, hair...), redesigned with each choice. */
  readonly groups: HTMLElement;
  private draft: Appearance | null = null;

  constructor(
    private readonly onChange: (a: Appearance) => void = () => {},
  ) {
    this.preview = h('canvas', { class: 'ui-char__preview', role: 'img', attrs: { 'aria-label': tr("Character preview") } });
    this.groups = h('div', { class: 'ui-char__groups' });
  }

  /** Appearance in editing (null before the first `set` ). */
  get value(): Appearance | null {
    return this.draft;
  }

  /** It changes the whole appearance (start of the edition, "Short") and redesigns. */
  set(a: Appearance): void {
    this.draft = a;
    this.paint();
  }

  private pick(key: PartKey, value: string): void {
    if (!this.draft || this.draft[key] === value) return;
    this.draft = fitToOptions({ ...this.draft, [key]: value }, key);
    this.paint(key);
    this.onChange(this.draft);
  }

  /** Redraw the preview and options; `focusKey` returns the focus to the marked option of that line. */
  paint(focusKey?: PartKey): void {
    const appearance = this.draft;
    if (!appearance) return;
    this.drawPreview(appearance);
    const options = editorOptions(appearance);
    const groups: HTMLFieldSetElement[] = [];
    let active: HTMLElement | null = null;
    for (const group of EDITOR_GROUPS) {
      const fieldset = h('fieldset', { class: 'ui-char__group' }, h('legend', { text: group.title }));
      for (const spec of group.rows) {
        if (!rowVisible(spec, appearance)) continue;
        const row = this.row(group.title, spec, appearance, options[spec.key]);
        fieldset.append(row);
        if (spec.key === focusKey) active = row.querySelector<HTMLElement>('[aria-checked="true"]');
      }
      groups.push(fieldset);
    }
    this.groups.replaceChildren(...groups);
    active?.focus();
  }

  private row(group: string, r: EditorRow, a: Appearance, values: readonly string[]): HTMLElement {
    const current = a[r.key] ?? '';
    const isColor = r.kind === 'color';
    const choices = isColor && current && !values.includes(current) ? [current, ...values] : values;
    const buttons: HTMLButtonElement[] = [];
    const fallback = !choices.includes(current);
    for (const [index, value] of choices.entries()) {
      const conflict = editorConflict(a, r.key, value);
      const caption = isColor ? value : styleLabel(r.key, value);
      const button = h('button', {
        type: 'button', role: 'radio', class: isColor ? 'ui-char__swatch' : 'ui-char__chip',
      });
      const active = value === current;
      button.tabIndex = active || (fallback && index === 0) ? 0 : -1;
      button.setAttribute('aria-checked', String(active));
      button.title = conflict ?? caption;
      if (conflict) button.setAttribute('aria-disabled', 'true');
      if (isColor) {
        button.style.setProperty('--swatch', value);
        button.setAttribute('aria-label', caption);
      } else {
        button.textContent = caption;
      }
      if (!conflict) button.addEventListener('click', () => this.pick(r.key, value));
      buttons.push(button);
    }
    const list = h(
      'div',
      { class: `ui-char__opts ui-char__opts--${r.kind}`, role: 'radiogroup', attrs: { 'aria-label': `${group}: ${r.label}`, 'data-key': r.key } },
      ...buttons,
    );
    list.addEventListener('keydown', (ev) => this.onRadioKey(ev, buttons, r.key, choices));
    return h('div', { class: 'ui-char__row' }, h('span', { class: 'ui-char__row-label', text: r.label }), list);
  }

  /** Arrows change the choice within the line (radiogroup pattern), skipping disabled options. */
  private onRadioKey(ev: KeyboardEvent, buttons: HTMLButtonElement[], key: PartKey, values: readonly string[]): void {
    const step = radioDirections.get(ev.key);
    if (step === undefined) return;
    ev.preventDefault();
    const size = buttons.length;
    const start = Math.max(0, buttons.findIndex(button => button === document.activeElement));
    let index = start;
    for (let remaining = size - 1; remaining > 0; remaining--) {
      index = (index + step + size) % size;
      if (buttons[index].getAttribute('aria-disabled') !== 'true') {
        this.pick(key, values[index]);
        break;
      }
    }
  }

  private drawPreview(a: Appearance): void {
    try {
      const s = officeCharacterSprite({ appearance: a, dir: 'down', pose: 'stand', frame: 0 });
      const c = this.preview;
      c.width = s.canvas.width * PREVIEW_SCALE;
      c.height = s.canvas.height * PREVIEW_SCALE;
      const g = c.getContext('2d');
      if (!g) return;
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(s.canvas, 0, 0, c.width, c.height);
    } catch (err) {
      // Art can still be under construction: the editor remains usable without the previous one.
      console.warn('[ui] fails to draw character preview', err);
    }
  }
}
