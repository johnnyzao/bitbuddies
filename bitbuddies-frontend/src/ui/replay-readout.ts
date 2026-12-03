import { intlLocale, tr } from '../../../shared/i18n';
import { dayKey, dayStart, shiftDay } from '../../../shared/timeline';
import type { TimelineDayInfo, TimelineReplay } from '../net/timeline';
import type { ChoiceMenu } from './component-motion';
import { h, setAttr, setStyleVar, setText } from './dom';
import { formatClock } from './format';

const dayFormat = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
export const replayTimeLabel = (moment: number) => formatClock(moment, false);

export function dayLabel(day: string, today: string): string {
  if (day === today) return tr("Today");
  return day === shiftDay(today, -1) ? tr("Yesterday") : dayFormat.format(dayStart(day));
}

export type ReplaySpan = Pick<TimelineReplay, 'day' | 'from' | 'to'>;
const seconds = 1000;

/** The slider and its progress rail share the same recording origin. */
export function replayPosition(span: ReplaySpan, timestamp: number) {
  const duration = Math.max(0, span.to - span.from);
  const elapsed = Math.min(duration, Math.max(0, timestamp - span.from));
  return {
    slider: Math.round(elapsed / seconds),
    maximum: Math.round(duration / seconds),
    position: (duration > 0 ? 100 * (elapsed / duration) : 0).toFixed(2) + '%',
  };
}

export class ReplayDayChoices {
  private feed?: readonly TimelineDayInfo[];
  private date?: string;

  constructor(private readonly menu: ChoiceMenu) {}

  render(days: readonly TimelineDayInfo[], selected?: string, today = dayKey(Date.now())): void {
    if (this.feed !== days || this.date !== today) {
      const options = days.map(({ day, from, to }) => ({
        value: day, label: dayLabel(day, today) + ' · ' + replayTimeLabel(from) + '–' + replayTimeLabel(to),
      }));
      this.menu.setOptions(options, selected);
      this.feed = days;
      this.date = today;
    } else if (selected !== undefined && selected !== this.menu.value) {
      this.menu.setValue(selected);
    }
  }
}

export class ReplayReadout {
  readonly time = h('strong', { class: 'ui-lapse__time', text: '--:--' });
  readonly duration = h('span', { class: 'ui-lapse__span' });
  private readonly badgeTime = h('strong', { class: 'ui-lapse-badge__time' });
  private readonly badgeDay = h('span', { class: 'ui-lapse-badge__day' });
  private readonly badgeNote = h('span', { class: 'ui-lapse-badge__note' });
  readonly badge = h('div', { class: 'ui-lapse-badge', hidden: true, role: 'status', attrs: { 'aria-live': 'off' } },
    h('span', { class: 'ui-lapse-badge__rec', attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'ui-lapse-badge__label', text: 'REPLAY' }), this.badgeTime, this.badgeDay, this.badgeNote);
  private readonly localDay = { today: '', day: '', label: '' };
  private minute: number | null = null;
  private clock = '';

  syncRange(replay: ReplaySpan, slider: HTMLInputElement): void {
    setText(this.duration, replayTimeLabel(replay.from) + '–' + replayTimeLabel(replay.to));
    setAttr(slider, 'max', String(replayPosition(replay, replay.from).maximum));
  }

  timeAt(start: number, range: HTMLInputElement): number {
    return start + Number(range.value) * seconds;
  }

  paint(replay: (ReplaySpan & Pick<TimelineReplay, 'isOff' | 'limited'>) | null, timestamp: number,
    range: HTMLInputElement, rail: HTMLElement, today = dayKey(Date.now())): void {
    if (!replay) { setText(this.time, '--:--'); return; }
    const minute = Math.floor(timestamp / 60_000);
    if (this.minute !== minute) {
      this.minute = minute;
      this.clock = replayTimeLabel(timestamp);
    }
    if (this.localDay.today !== today || this.localDay.day !== replay.day) {
      this.localDay.label = replay.day === today ? '' : dayLabel(replay.day, today);
      this.localDay.today = today;
      this.localDay.day = replay.day;
    }
    const missing = replay.isOff(timestamp)
      ? replay.limited ? tr("recording paused (daily limit)") : tr("no data (server off)")
      : '';
    setText(this.time, this.clock);
    setText(this.badgeTime, this.clock);
    setText(this.badgeDay, this.localDay.label);
    setText(this.badgeNote, missing);
    const { slider, position } = replayPosition(replay, timestamp);
    const value = String(slider);
    if (document.activeElement !== range && range.value !== value) range.value = value;
    setStyleVar(rail, '--p', position);
    setAttr(range, 'aria-valuetext', [this.clock, this.localDay.label].filter(Boolean).join(', '));
  }
}
