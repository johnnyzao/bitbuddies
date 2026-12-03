import { h } from './dom';

export function preferenceSwitch(labelId: string, toggle: () => void): HTMLButtonElement {
  const knob = h('span', { class: 'ui-switch__knob' });
  const control = h('button', { type: 'button', role: 'switch', class: 'ui-switch', on: { click: toggle } }, knob);
  control.setAttribute('aria-labelledby', labelId);
  control.setAttribute('aria-checked', 'false');
  return control;
}
