import type { DayStatsResponse, WaitDayStats } from '../../../shared/daystats';
import { intlLocale, tr } from '../../../shared/i18n';
import officeDay from '../art/diary-office-day.png';
import officeNight from '../art/diary-office-night.png';
import { createAvatar, createAvatarPlaceholder } from './avatar';
import type { UiContext } from './context';
import { formatAgentTime } from './daystats-model';
import { overlappingWaits } from './day-diary-model';
import { h } from './dom';
import { ICONS } from './icons';

function overlapGuide(waits: readonly WaitDayStats[], clock: (value: number) => string) {
  const overlap = overlappingWaits(waits);
  if (!overlap) return null;
  const { first, second, start, end, from, to } = overlap;
  const width = to - from;
  const band = (left: number, right: number, style: string) => h('i', {
    class: style, style: `left:${(left - from) / width * 100}%;width:${(right - left) / width * 100}%`,
  });
  return h('details', { class: 'ui-diary__overlap' },
    h('summary', { attrs: { 'data-focus-key': 'overlap' }, text: tr('How is waiting time counted?') }),
    h('div', { class: 'ui-diary__overlap-body' }, h('strong', { text: `${clock(from)}–${clock(to)}` }),
      ...[first, second].map(wait => h('div', { class: 'ui-diary__overlap-row', attrs: { 'aria-hidden': 'true' } },
        h('span', { text: wait.agentName }), h('div', { class: 'ui-diary__overlap-track' },
          band(wait.start, wait.end, 'is-wait'), band(start, end, 'is-overlap')))),
      h('p', { text: tr('{0} and {1} waited at the same time for {2}. Their waits add up to {3}, but occupy {4} of your day.', [
        first.agentName, second.agentName, formatAgentTime(end - start),
        formatAgentTime(first.end - first.start + second.end - second.start), formatAgentTime(width),
      ]) })));
}

export function diaryLead(report: DayStatsResponse, ctx: Pick<UiContext, 'agent'>, clock: (value: number) => string, showWaits: () => void) {
  const { stats, today } = report;
  const { totals } = stats;
  const day = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(stats.day + 'T12:00:00Z'));
  const current = stats.day === today ? stats.currentWait ?? stats.waits.find(wait => wait.ongoing) : undefined;
  const subject = current ?? stats.waits.reduce<WaitDayStats | undefined>((latest, wait) => !latest || wait.start > latest.start ? wait : latest, undefined);
  const scene = h('figure', { class: 'ui-diary__scene' },
    h('img', { class: 'ui-diary__scene-day', attrs: { src: officeDay, alt: '', width: 188, height: 94 } }),
    h('img', { class: 'ui-diary__scene-night', attrs: { src: officeNight, alt: '', width: 188, height: 94 } }),
    h('figcaption', { text: tr('BitBuddies office') }));
  const main = h('section', { class: 'ui-diary__lead' },
    h('div', {}, h('p', { class: 'ui-diary__date', text: day }), h('h3', { text: tr('Office diary') }),
      h('strong', { class: 'ui-diary__headline', text: formatAgentTime(totals.waitWallMs) }),
      h('p', { class: 'ui-diary__unit', text: tr('with someone waiting on you') }),
      h('p', { class: 'ui-diary__muted', text: tr('{0} of waiting time across agents', [formatAgentTime(totals.ms.waiting)]) }),
      overlapGuide(stats.waits, clock)), scene);
  if (!subject) return [main];
  const agent = current ? ctx.agent(subject.agentId) : undefined;
  const lead = agent ? createAvatar(agent, 'sm') : createAvatarPlaceholder('sm');
  if (!agent) {
    lead.classList.add('ui-diary__dispatch-icon');
    lead.innerHTML = current ? ICONS.hand : ICONS.clock;
  }
  return [main, h('aside', { class: 'ui-diary__dispatch' }, lead,
    h('div', {}, h('strong', { text: current ? tr('Needs a response now') : tr('Latest recorded wait') }),
      h('p', { class: 'ui-diary__muted', text: [subject.agentName, subject.roomName, subject.reason].filter(Boolean).join(' · ') })),
    h('button', { type: 'button', class: 'ui-btn', attrs: { 'data-focus-key': 'go:waits' }, text: tr('View waits'), on: { click: showWaits } }))];
}

