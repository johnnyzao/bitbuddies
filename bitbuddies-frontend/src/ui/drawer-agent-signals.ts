import { tr } from '../../../shared/i18n';
import type { agentActivity, agentCommands, agentWaitingNotice } from './drawer-agent-data';
import { DrawerQuestions } from './drawer-rows';
import { h, setHidden, setTitle } from './dom';
import { ICONS } from './icons';

function datum<K extends 'p' | 'span' | 'pre'>(tag: K, css: string, value = '') {
  const text = document.createTextNode(value);
  const el = h(tag, { class: css }, text);
  return {
    el,
    set(next: string) { if (text.data !== next) text.data = next; },
  };
}

function alertBox(title: string, icon: 'hand' | 'hourglass', ...message: HTMLElement[]) {
  const shell = icon === 'hourglass';
  const marker = h('span', {
    class: shell ? 'ui-alert__icon ui-hourglass' : 'ui-alert__icon',
    attrs: { 'aria-hidden': 'true' },
  });
  marker.innerHTML = ICONS[icon];
  return h('div', { class: shell ? 'ui-alert ui-alert--shell' : 'ui-alert', role: shell ? undefined : 'alert', hidden: true },
    marker, h('div', {}, h('strong', { class: 'ui-alert__title', text: title }), ...message));
}

export function mountDrawerAgentSignals() {
  const request = datum('p', 'ui-alert__text');
  const questions = h('div', { class: 'ui-ask', hidden: true });
  const preview = new DrawerQuestions(questions);
  const install = h('p', { class: 'ui-ask__answer-hint', hidden: true,
    text: tr('With the bitbuddies-permissions plugin (npm run mod:install), you can answer questions from here.') });
  const attention = alertBox(tr('Needs you'), 'hand', request.el, questions, install);

  const command = datum('p', 'ui-alert__text');
  const phase = datum('span', 'ui-shell-mood__text');
  const countdown = datum('span', 'ui-shell-mood__next');
  const shell = alertBox(tr('Waiting on shell'), 'hourglass', command.el, h('p', { class: 'ui-shell-mood' }, phase.el, countdown.el));

  const glyph = datum('span', 'ui-now__icon');
  glyph.el.ariaHidden = 'true';
  const summary = datum('span', 'ui-now__text');
  const elapsed = datum('span', 'ui-now__time');
  const origin = datum('span', 'ui-now__origin');
  const detail = datum('pre', 'ui-mono');
  const activity = h('div', { class: 'ui-now' }, glyph.el, h('div', { class: 'ui-now__body' }, summary.el, elapsed.el, origin.el));
  const details = h('details', { class: 'ui-now__details' }, h('summary', { text: tr('Details') }), detail.el);

  return {
    attention, shell, activity, details,
    closeDetails() { details.open = false; },
    showAttention(value: ReturnType<typeof agentWaitingNotice>) {
      preview.update(value.question);
      if (value.text) request.set(value.text);
      setHidden(install, !value.showHint);
      setHidden(attention, !value.show);
    },
    showCommand(value: ReturnType<typeof agentCommands>['wait']) {
      setHidden(shell, !value);
      if (!value) return;
      command.set(value.label);
      phase.set(value.mood);
      countdown.set(value.next);
      setHidden(countdown.el, value.next.length === 0);
      setTitle(countdown.el, tr("Countdown until the next waiting animation. The office guide explains each stage."));
    },
    showActivity(value: ReturnType<typeof agentActivity>) {
      glyph.set(value.icon);
      summary.set(value.description);
      elapsed.set(value.time);
      origin.set(value.origin);
      setHidden(origin.el, value.origin.length === 0);
      summary.el.classList.toggle('is-error', value.failed);
      detail.set(value.detail);
      setHidden(details, value.detail.length === 0);
    },
  };
}
