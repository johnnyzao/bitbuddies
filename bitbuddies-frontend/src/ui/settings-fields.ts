import { tr } from '../../../shared/i18n';
import { attachSegmentedMotion } from './component-motion';
import { h, setAttr, setText } from './dom';
import type { notificationState } from './notify';
import type { UiPrefs } from './prefs';
import { preferenceSwitch } from './preference-switch';

type OfficeChoice = 'bubbles' | 'liveliness' | 'daylight' | 'theme';
type Value<K extends OfficeChoice> = UiPrefs[K];
type FieldPort = { read(): UiPrefs; change(patch: Partial<UiPrefs>): void };
type ChoiceField = { row: HTMLElement; refresh(prefs: UiPrefs): void };

function choose<K extends OfficeChoice>(
  port: FieldPort,
  key: K,
  label: string,
  values: ReadonlyArray<readonly [Value<K>, string]>,
  hint?: string,
  signal?: AbortSignal,
): ChoiceField {
  const radios = h('div', { class: 'ui-seg', role: 'radiogroup', attrs: { 'aria-label': label } });
  const options = values.map(([value, text]) => ({
    value,
    button: h('button', { type: 'button', role: 'radio', class: 'ui-seg__opt', attrs: { 'aria-checked': 'false' }, text }),
  }));
  radios.append(...options.map(option => option.button));
  const syncMotion = attachSegmentedMotion(radios, signal);
  const apply = (value: Value<K>) => {
    for (const option of options) {
      const selected = option.value === value;
      setAttr(option.button, 'aria-checked', String(selected));
      option.button.tabIndex = selected ? 0 : -1;
    }
    syncMotion();
  };
  for (const { button, value } of options) {
    button.addEventListener('click', () => {
      apply(value);
      port.change({ [key]: value });
    });
  }
  const caption = h('span', { class: 'ui-set__label', text: label });
  const row = h('div', { class: 'ui-set ui-set--stack' }, caption, radios, hint ? h('span', { class: 'ui-set__hint', text: hint }) : null);
  return { row, refresh: prefs => apply(prefs[key]) };
}

function optionSwitch(label: string, text: string, activate: () => void) {
  const labelId = `ui-sw-${label.replace(/\W+/g, '-').toLowerCase()}`;
  const switchButton = preferenceSwitch(labelId, activate);
  const hint = h('span', { class: 'ui-set__hint', text });
  const description = h('div', { class: 'ui-set__text' }, h('span', { class: 'ui-set__label', text: label, attrs: { id: labelId } }), hint);
  return {
    row: h('div', { class: 'ui-set' }, description, switchButton),
    refresh(checked: boolean, disabled = false, hintText = text) {
      setAttr(switchButton, 'aria-checked', String(checked));
      switchButton.disabled = disabled;
      setText(hint, hintText);
    },
  };
}

interface SwitchReading {
  demo: boolean;
  demoPending: boolean;
  notifications: ReturnType<typeof notificationState>;
  notificationPending: boolean;
}

export function mountSettingsFields(port: FieldPort, commands: { demo(): void; notifications(): void }, signal?: AbortSignal) {
  const names = optionSwitch(tr("Show names"), tr("A name tag above each character."), () => port.change({ showNames: !port.read().showNames }));
  const notificationsHint = tr("Show a desktop alert for requests that need your reply while this tab is in the background.");
  const notifications = optionSwitch(tr("Browser notifications"), notificationsHint, commands.notifications);
  const demo = optionSwitch(tr("Demo mode"), tr("Show demo characters in the same office as your live sessions."), commands.demo);
  const suggestions = optionSwitch(tr('Show reply suggestions'),
    tr('Local suggestions for selected Codex replies. Press Tab to insert one as a draft.'), () =>
      port.change({ chatSuggestions: !port.read().chatSuggestions }));

  const bubbles = choose(port, 'bubbles', tr("Activity bubbles"), [
    ['all', tr("All")], ['important', tr("Important")], ['none', tr("None")],
  ], undefined, signal);
  const liveliness = choose(port, 'liveliness', tr("Movement around the office"), [
    ['calm', tr("Relaxed")], ['normal', tr("Normal")], ['lively', tr("Lively")],
  ], undefined, signal);
  const daylight = choose(port, 'daylight', tr("Day/night cycle"), [
    ['auto', tr("Automatic")], ['day', tr("Always day")], ['night', tr("Always night")],
  ], tr("Automatic lighting follows this computer's clock, including the sky and the light through the windows."), signal);
  const theme = choose(port, 'theme', tr("Office theme"), [
    ['auto', tr("Automatic")], ['none', tr("None")], ['christmas', tr("Christmas")], ['halloween', tr("Halloween")],
  ], tr("Use the seasonal office in October and from November 1 through December 26. Pick None to keep the everyday office all year."), signal);
  const fields = [theme, bubbles, liveliness, daylight];
  return {
    theme: theme.row,
    office: [names.row, bubbles.row, liveliness.row, daylight.row],
    alerts: notifications.row,
    suggestions: suggestions.row,
    demo: demo.row,
    render(state: SwitchReading) {
      const prefs = port.read();
      const denied = state.notifications === 'denied';
      const unsupported = state.notifications === 'unsupported';
      names.refresh(prefs.showNames);
      suggestions.refresh(prefs.chatSuggestions);
      demo.refresh(state.demo, state.demoPending);
      const hint = unsupported ? tr("Desktop notifications are unavailable in this browser.")
        : denied ? tr("The browser blocked notifications. Allow them for this site and try again.")
        : notificationsHint;
      notifications.refresh(prefs.browserNotifications, unsupported || state.notificationPending, hint);
      for (const field of fields) field.refresh(prefs);
    },
  };
}
