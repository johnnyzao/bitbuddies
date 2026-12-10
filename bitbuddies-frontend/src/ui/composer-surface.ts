import { tr } from '../../../shared/i18n';
import { MESSAGE_MAX } from '../../../shared/messages';
import type { Provider } from '../../../shared/types';
import { composerTip, sendStatusText, type ComposerMode, type SendState } from './composer-model';
import { h, setAttr, setHidden, setText, setTitle } from './dom';

export type ComposerVariant = 'drawer' | 'terminal';

export function composerControls(variant: ComposerVariant, mode: ComposerMode, name: string | undefined, provider: Provider) {
  const terminal = variant === 'terminal';
  if (mode.kind !== 'ready') {
    return {
      input: { disabled: true, label: mode.text, placeholder: mode.text, title: mode.text },
      row: terminal,
      hint: !terminal && mode.kind === 'hint' ? mode.text : null,
      tip: null,
    };
  }
  const addressee = name ?? tr('the agent');
  return {
    input: {
      disabled: false,
      label: tr('Message to {0}', [addressee]),
      placeholder: terminal
        ? tr("Write to {0}. Enter sends and Shift+Enter starts a new line.", [addressee])
        : tr('Message to {0}…', [addressee]),
      title: '',
    },
    row: true,
    hint: null,
    tip: terminal ? null : composerTip(provider),
  };
}

type SurfaceState = ReturnType<typeof composerControls>;

const announcement = (classes: string) => h('p', {
  class: classes, hidden: true, role: 'status', attrs: { 'aria-live': 'polite' },
});

export function mountComposerSurface(variant: ComposerVariant, microphone: HTMLButtonElement, dictationStatus: HTMLElement, send: () => void) {
  const terminal = variant === 'terminal';
  const field = h('textarea', {
    class: terminal ? 'ui-msg__input ui-term__input' : 'ui-msg__input',
    attrs: { rows: 1, maxlength: MESSAGE_MAX, autocomplete: 'off', enterkeyhint: 'send' },
  });
  const submit = h('button', {
    class: terminal ? 'ui-msg__send' : 'ui-btn ui-msg__send',
    type: 'button',
    title: tr('Send (Enter)'),
    attrs: { 'aria-label': tr('Send the message') },
    on: { click: send },
  }, terminal ? '↵' : tr('Send'));
  const row = terminal
    ? h('div', { class: 'ui-msg__row ui-term__prompt ui-term__prompt--mic' },
      h('span', { class: 'ui-term__caret', text: '>', attrs: { 'aria-hidden': 'true' } }), field, microphone, submit)
    : h('div', { class: 'ui-msg__row' }, h('span', { class: 'bb-field ui-msg__field' }, field), microphone, submit);
  row.addEventListener('mousedown', event => {
    if (event.target !== row || field.disabled) return;
    event.preventDefault();
    field.focus();
  });
  const hint = h('p', { class: 'ui-msg__hint', hidden: true });
  const tip = terminal ? null : h('p', { class: 'ui-msg__tip', text: composerTip() });
  const receipt = announcement('ui-msg__status');
  const shortcut = h('small', { class: 'ui-msg__prediction-hint', hidden: true, attrs: { 'aria-hidden': 'true' } },
    tr('Tab to insert the suggestion'));
  const element = h('div', { class: 'ui-msg ui-msg--' + variant }, hint, row, shortcut, dictationStatus, receipt, tip);
  let placeholder = '';
  let suggestion = '';

  return {
    element, field, submit, row,
    showSuggestion(text: string) {
      suggestion = text;
      setAttr(field, 'placeholder', text || placeholder);
      setAttr(field, 'aria-keyshortcuts', text ? 'Tab Escape' : null);
      setAttr(field, 'aria-description', text ? tr('Suggestion: {0} Press Tab to insert it or Escape to ignore it.', [text]) : null);
      field.classList.toggle('has-prediction', !!text);
      setHidden(shortcut, !text);
    },
    show({ input, row: visible, hint: explanation, tip: advice }: SurfaceState, microphoneVisible: boolean) {
      field.disabled = input.disabled;
      placeholder = input.placeholder;
      setAttr(field, 'placeholder', suggestion || placeholder);
      setAttr(field, 'aria-label', input.label);
      setTitle(field, input.title);
      row.classList.toggle('is-disabled', input.disabled);
      setHidden(row, !visible);
      setHidden(submit, input.disabled);
      setHidden(microphone, !microphoneVisible);
      setHidden(hint, explanation === null);
      setText(hint, explanation ?? '');
      if (tip) {
        setHidden(tip, advice === null);
        if (advice !== null) setText(tip, advice);
      }
    },
    showReceipt(state: SendState | undefined, now: number, provider: Provider) {
      const notice = sendStatusText(state, now, provider);
      setText(receipt, notice);
      setHidden(receipt, !notice);
      receipt.classList.toggle('is-error', state?.phase === 'failed' || state?.phase === 'rejected');
      receipt.classList.toggle('is-ok', state?.phase === 'delivered');
    },
  };
}

export const composerDictationStatus = () => announcement('ui-msg__status ui-msg__dictation');
