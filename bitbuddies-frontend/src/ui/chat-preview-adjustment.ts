import { tr } from '../../../shared/i18n';
import { h, setHidden, setText } from './dom';

export const adjustmentKeys = ['text', 'fontSize', 'fontFamily', 'color', 'letterSpacing', 'opacity'] as const;
export type AdjustmentKey = typeof adjustmentKeys[number];
export type AdjustmentValues = Partial<Record<AdjustmentKey, string>>;
export type AdjustmentChanges = Partial<Record<AdjustmentKey, { before: string; after: string }>>;
export type AdjustmentAction = 'read' | 'apply' | 'undo';
export type AdjustmentReply = { current: AdjustmentValues; changes: AdjustmentChanges; applied: boolean };

function readValues(raw: unknown): AdjustmentValues {
  const result: AdjustmentValues = {};
  if (!raw || typeof raw !== 'object') return result;
  for (const key of adjustmentKeys) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === 'string') result[key] = value.slice(0, 200).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ');
  }
  return result;
}

export function readAdjustment(data: unknown, id: number): AdjustmentReply | false | undefined {
  if (!data || typeof data !== 'object') return;
  const reply = data as Record<string, unknown>;
  if (reply.bitbuddiesPreviewAdjusted !== id) return;
  if (reply.ok !== true) return false;
  const current = readValues(reply.current);
  const before = readValues(reply.before);
  const adjusted = Array.isArray(reply.changed) ? reply.changed.slice(0, adjustmentKeys.length) : [];
  const changes: AdjustmentChanges = {};
  for (const key of adjustmentKeys) {
    const from = before[key], to = current[key];
    if (adjusted.includes(key) && from !== undefined && to !== undefined && from !== to) changes[key] = { before: from, after: to };
  }
  return Object.keys(current).length ? { current, changes, applied: adjustmentKeys.some(key => adjusted.includes(key)) } : false;
}

const fieldLabel = (key: AdjustmentKey): string => ({
  text: tr('Text'), fontSize: tr('Font size (px)'), fontFamily: tr('Font family'),
  color: tr('Text colour (hex)'), letterSpacing: tr('Letter spacing (px)'), opacity: tr('Opacity (0–1)'),
})[key];

const rgbHex = (value: string): string => {
  const rgb = /^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\)$/.exec(value);
  return rgb ? '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('') : value;
};

/** Bare numbers in size fields are CSS pixels. Untouched values are never sent back to the page. */
export function editedStyles(values: AdjustmentValues, current: AdjustmentValues): AdjustmentValues {
  const patch: AdjustmentValues = {};
  for (const key of adjustmentKeys) {
    const previous = current[key], next = values[key];
    if (previous === undefined || next === undefined || next === (key === 'color' ? rgbHex(previous) : previous)) continue;
    const trimmed = next.trim();
    patch[key] = key === 'text' ? next
      : (key === 'fontSize' || key === 'letterSpacing') && /^-?\d+(?:\.\d+)?$/.test(trimmed) ? trimmed + 'px' : trimmed;
  }
  return patch;
}

export function adjustmentEditor(
  send: (action: AdjustmentAction, values?: AdjustmentValues) => Promise<AdjustmentReply | false | undefined>,
  changed: (changes: AdjustmentChanges) => void,
): HTMLElement {
  const form = h('form', { class: 'ui-preview-adjustment' });
  const fields = h('div', { class: 'ui-preview-adjustment__fields' });
  const status = h('p', { class: 'ui-preview-request__note', role: 'status' });
  const apply = h('button', { type: 'submit', class: 'ui-btn', text: tr('Apply temporarily'), attrs: { disabled: true } });
  const undo = h('button', { type: 'button', class: 'ui-btn', text: tr('Undo changes'), attrs: { disabled: true },
    on: { click: () => { void run('undo'); } } });
  const editor = h('details', {}, h('summary', { text: tr('Adjust') }), form);
  form.append(fields, status, h('div', { class: 'ui-preview-request__actions' }, undo, apply));
  let busy = false;
  let reply: AdjustmentReply | undefined;
  const inputs = new Map<AdjustmentKey, HTMLInputElement>();
  const patch = () => editedStyles(Object.fromEntries([...inputs].map(([key, field]) => [key, field.value])), reply?.current ?? {});
  const sync = () => {
    apply.disabled = busy || !Object.keys(patch()).length;
    undo.disabled = busy || !reply?.applied;
  };
  const run = async (action: AdjustmentAction) => {
    if (busy) return;
    busy = true;
    sync();
    const result = await send(action, action === 'apply' ? patch() : undefined);
    busy = false;
    if (!editor.isConnected) return;
    if (!result) {
      if (action === 'read') { fields.replaceChildren(); inputs.clear(); reply = undefined; }
      setText(status, action === 'apply' && result === false
        ? tr('Check the values, or select the element again if it changed.')
        : tr('This element is no longer available for adjustments.'));
      sync();
      return;
    }
    reply = result;
    changed(result.changes);
    for (const key of adjustmentKeys) {
      const current = result.current[key];
      let field = inputs.get(key);
      if (current === undefined) {
        if (field) { field.parentElement?.remove(); inputs.delete(key); }
        continue;
      }
      if (!field) {
        field = h('input', { type: 'text', attrs: { maxlength: 200 }, on: { input: sync } });
        inputs.set(key, field);
        fields.append(h('label', {}, fieldLabel(key), field));
      }
      field.value = key === 'color' ? rgbHex(current) : current;
    }
    setText(status, action === 'apply' ? tr('Temporary changes are visible in this page.') : action === 'undo'
      ? tr('Temporary changes undone.') : tr('Changes here do not edit the project files.'));
    setHidden(fields, false);
    sync();
  };
  form.addEventListener('submit', event => { event.preventDefault(); if (!apply.disabled) void run('apply'); });
  editor.addEventListener('toggle', () => { if (editor.open) void run('read'); });
  return editor;
}
