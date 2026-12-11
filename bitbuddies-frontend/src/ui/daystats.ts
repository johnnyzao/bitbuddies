import {
  dayKeyOf,
  daysFromHours,
  queryDay,
  StatsBook,
  StatsTracker,
  systemTimeZone,
  TIMED_STATUSES,
  type DayStatsResponse,
  type StatsDaysResponse,
  type StatsSource,
  type TimedStatus,
} from '../../../shared/daystats';
import { seedDemoHistory } from '../../../shared/demo/daystats';
import type { OfficeStore } from '../net/store';
import type { UiComponent, UiContext } from './context';
import { attachScrollbar, attachSegmentedMotion, ChoiceMenu } from './component-motion';
import { PopupShell } from './popup-shell';
import { h, iconButton, setHidden, setText } from './dom';
import {
  ALL_VISIBLE,
  dayLabel,
  formatAgentTime,
  isEmptyDay,
  statusSummary,
  waitRows,
} from './daystats-model';
import { ChartDisplay, ChartTip, replaceChartContent } from './daystats-chart-controls';
import { hourComparison, projectComparison } from './daystats-comparison';
import { dayWaitList } from './daystats-summary';
import { DayStatsSession, httpDaySource, type DaySource } from './daystats-session';
import { dayReportCard, mountDaySource, reportDays } from './day-report-controls';
import { readDayAccounts } from './day-account-readings';
import { formatClock } from './format';
import { ICONS } from './icons';
import { tr } from '../../../shared/i18n';
import { diaryHours, diaryScope, rankedProjects } from './day-diary-model';
import { animateDiary, animateFills, ringReading, stateRing } from './day-diary-charts';
import { diaryLead } from './day-diary-summary';
import { diaryAccounts } from './day-diary-accounts';
import type { UsageCircuit } from './usage-circuit';
import './day-diary.css';

const NOTE =
  tr("Agent time is counted per session. When two agents each work an hour at the same time, that adds two hours to the total. ") +
  tr("Waiting on you measures the time a session spent waiting for a permission decision, an answer or a choice. ") +
  tr("BitBuddies only counts what happens while it's running.");

class LocalSource implements DaySource {
  private readonly zone = systemTimeZone();
  private readonly book = new StatsBook(at => dayKeyOf(at, this.zone));
  private readonly tracker = new StatsTracker(this.book, { startedAt: Date.now() });
  private nextSample = 0;

  constructor(store: OfficeStore) {
    const collect = (snapshot: NonNullable<OfficeStore['snapshot']>) => {
      const observedAt = Date.now();
      if (observedAt < this.nextSample) return;
      if (this.nextSample === 0) seedDemoHistory(this.book, snapshot, observedAt, this.zone);
      this.tracker.observe(snapshot, observedAt);
      this.nextSample = observedAt + 1_000;
    };
    if (store.snapshot) collect(store.snapshot);
    store.on('snapshot', collect);
  }

  async days(tz: string): Promise<StatsDaysResponse> {
    const today = dayKeyOf(Date.now(), tz);
    const dates = new Set<string>([today]);
    for (const entry of this.book.list()) {
      for (const date of daysFromHours(entry.hoursWithData(), tz)) dates.add(date);
    }
    // Mock has a demo-only calendar, but no real/demo switch.
    const demoDays = Array.from(dates).sort().reverse();
    return { tz, today, days: [], demoDays, demoAvailable: false };
  }

  async day(day: string, tz: string): Promise<DayStatsResponse> {
    const serverTime = Date.now();
    const stats = queryDay(this.book.list(), day, tz, serverTime);
    return { source: 'demo', demoAvailable: false, today: dayKeyOf(serverTime, tz), serverTime, stats };
  }
}

type TableKey = 'rooms' | 'hours';

export class DayPanel implements UiComponent {
  readonly el: HTMLDialogElement;
  private readonly session: DayStatsSession;
  private readonly charts = new ChartDisplay();
  private readonly projectMenu: ChoiceMenu;
  private project = '';
  private hour?: number;
  private state?: TimedStatus;
  private account = '';
  private rank: 'working' | 'waiting' = 'working';
  private readonly rankControl: HTMLElement;
  private readonly syncRank: () => void;
  private reading = '';
  private consumptionSeen = false;
  private consumptionObserver?: IntersectionObserver;
  private circuits: UsageCircuit[] = [];
  private readonly syncScroll: () => void;
  private demoSeen: boolean | undefined;
  private readonly shell: PopupShell;

  private dayMenu: ChoiceMenu;
  private readonly dataSource: ReturnType<typeof mountDaySource>;
  private status: HTMLElement;
  private statusText: HTMLElement;
  private retry: HTMLButtonElement;
  private content: HTMLElement;
  private readonly chartTip: ChartTip;

  /** `button` = the "My day" button of the top bar ( ui/daystats-launcher.ts ), which reflects whether the window is open. */
  constructor(
    private ctx: UiContext,
    private button: HTMLElement,
  ) {
    const source = ctx.store.mock ? new LocalSource(ctx.store) : httpDaySource;
    this.session = new DayStatsSession(source, systemTimeZone(), {
      open: () => this.el.open,
      change: event => {
        if (event === 'resolved') {
          if (!this.dayMenu.isOpen && !this.projectMenu.isOpen) this.renderAll();
        }
        else if (event === 'failed') {
          this.ctx.announce(tr("Couldn't load the day's stats."));
          const report = this.session.report;
          if (report) this.renderControls(report);
        } else this.renderStatus();
      },
    });

    this.dayMenu = new ChoiceMenu('ui-day-select', tr("Day"), [], (day) => this.pickDay(day));
    this.dayMenu.el.classList.add('ui-day__select');
    this.projectMenu = new ChoiceMenu('ui-diary-project-options', tr('Project'), [], project => this.pickProject(project));
    this.projectMenu.trigger.dataset.focusKey = 'project:menu';
    const ranks = (['working', 'waiting'] as const).map(metric => h('button', {
      class: 'ui-seg__opt', role: 'radio', type: 'button',
      attrs: { 'data-metric': metric, 'data-focus-key': `rank:${metric}`, 'aria-checked': String(this.rank === metric) },
      text: metric === 'working' ? tr('Working') : tr('Waiting on you'),
      on: { click: () => { if (this.rank !== metric) { this.rank = metric; this.renderAll('rank'); } } },
    }));
    this.rankControl = h('div', { class: 'ui-seg', role: 'radiogroup', attrs: { 'aria-label': tr('Project comparison') } }, ...ranks);
    this.syncRank = attachSegmentedMotion(this.rankControl);
    this.dataSource = mountDaySource(source => this.pickSource(source));
    const close = iconButton(ICONS.close, tr("Close (Esc)"), () => this.close(), 'ui-icon-btn--sm');

    this.statusText = h('span', {});
    this.retry = h('button', { class: 'ui-link-btn', type: 'button', text: tr("Try again"), hidden: true, on: { click: () => void this.session.refresh(true) } });
    // Without aria-live: "updated to..." would change every 30 s; errors are announced separately.
    this.status = h('p', { class: 'ui-day__status' }, this.statusText, this.retry);
    this.content = h('div', { class: 'ui-day__content' });
    const tip = h('div', { class: 'ui-day__tip', role: 'tooltip', hidden: true, attrs: { 'aria-hidden': 'true' } });

    const body = h('div', { class: 'ui-day__body', attrs: { id: 'ui-day-body' } }, this.status, this.content, h('p', { class: 'ui-day__note', text: NOTE }));
    const scroll = attachScrollbar(body, tr("My day"));
    this.syncScroll = scroll.sync;
    body.addEventListener('toggle', this.syncScroll, true);
    this.el = h(
      'dialog',
      { class: 'ui-dialog ui-day', attrs: { id: 'ui-day', 'aria-labelledby': 'ui-day-title' } },
      h(
        'div',
        { class: 'ui-dialog__head ui-day__head' },
        h('div', { class: 'ui-day__title' }, h('h2', { text: tr("My day"), attrs: { id: 'ui-day-title' } }), this.dataSource.badge),
        h('div', { class: 'ui-day__controls' }, this.dayMenu.el, this.dataSource.el),
        close,
      ),
      scroll.el,
      tip,
    );
    this.chartTip = new ChartTip(this.el, tip);
    this.shell = new PopupShell(this.el, () => this.close());
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.el.addEventListener('close', () => this.onClosed());
    this.el.addEventListener('scroll', () => this.chartTip.hide(), true);
  }

  get isOpen(): boolean {
    return this.el.open;
  }

  open(): void {
    if (this.el.open) return;
    // It always opens today (the page may have been open overnight).
    this.session.resetToday();
    this.reading = '';
    this.shell.show();
    this.button.setAttribute('aria-expanded', 'true');
    void this.session.refresh(true);
  }

  close(): void {
    this.shell.close();
  }

  toggle(): void {
    if (this.el.open) this.close();
    else this.open();
  }

  /** The demo has been turned on or off with the window open: reloads (the default font changes). */
  render(): void {
    const demo = this.ctx.store.snapshot?.meta.demo;
    if (demo === this.demoSeen) return;
    const changed = this.demoSeen !== undefined;
    this.demoSeen = demo;
    if (changed && this.el.open && !this.ctx.store.mock) void this.session.refresh(true);
  }

  private onClosed(): void {
    this.dayMenu.close(false, true);
    this.projectMenu.close(false, true);
    this.stopConsumption();
    this.session.stop();
    this.chartTip.hide();
    this.button.setAttribute('aria-expanded', 'false');
  }

  private pickDay(day: string): void {
    void this.session.browse(day);
  }

  private pickSource(source: StatsSource): void {
    void this.session.switchTo(source);
  }

  private renderStatus(): void {
    this.el.classList.toggle('is-loading', this.session.loading && !!this.session.report);
    setHidden(this.retry, !this.session.error);
    if (this.session.error) setText(this.statusText, tr("Couldn't load the stats ({0}).", [this.session.error]));
    else if (this.session.loading && !this.session.report) setText(this.statusText, tr("Loading…"));
    else if (this.session.report) {
      const today = this.session.report.stats.day === this.session.report.today;
      setText(this.statusText, today ? tr("Last refreshed at {0}. Checks repeat every 30 seconds.", [formatClock(this.session.report.serverTime)]) : '');
    }
  }

  private renderAll(event?: Parameters<typeof animateDiary>[1]): void {
    const res = this.session.report;
    if (!res) return;
    const reading = res.source + ':' + res.stats.day;
    if (this.reading !== reading) {
      this.reading = reading;
      this.project = '';
      this.hour = this.state = undefined;
      this.account = '';
      this.rank = 'working';
      this.consumptionSeen = false;
      this.content.closest('.bb-scroll__viewport')?.scrollTo(0, 0);
      event = 'open';
    }
    this.stopConsumption();
    this.renderControls(res);
    this.chartTip.hide();
    const overlapOpen = this.content.querySelector<HTMLDetailsElement>('.ui-diary__overlap')?.open;
    const previousRing = ringReading(this.content);
    replaceChartContent(this.content, () => this.sections(res));
    const overlap = this.content.querySelector<HTMLDetailsElement>('.ui-diary__overlap');
    if (overlap && overlapOpen && event !== 'open') overlap.open = true;
    this.syncRank();
    this.syncScroll();
    if (event) animateDiary(this.content, event, previousRing);
    this.watchConsumption();
  }

  private renderControls(res: DayStatsResponse): void {
    this.dataSource.show(res);
    const days = reportDays(res, this.session.calendar);
    const selectFocused = this.dayMenu.el.contains(document.activeElement);
    this.dayMenu.setOptions(days.map((d) => ({ value: d, label: dayLabel(d, res.today) })), res.stats.day);
    this.dayMenu.setDisabled(days.length < 2);
    if (selectFocused && this.dayMenu.trigger.disabled && this.el.open) {
      this.el.querySelector<HTMLElement>('.ui-dialog__head > button')?.focus({ preventScroll: true });
    }
  }

  private sections(res: DayStatsResponse): HTMLElement[] {
    const stats = res.stats;
    const { provider } = readDayAccounts(stats.accounts, id => this.ctx.account(id));
    const timeLabel = (time: number) => formatClock(time, false);
    const out = diaryLead(res, this.ctx, timeLabel, () => this.jumpTo('ui-day-waits'));
    const usage = diaryAccounts(res, this.ctx, this.account, id => {
      this.account = this.account === id ? '' : id;
      this.renderAll('account');
    });
    this.circuits = usage.circuits;
    if (isEmptyDay(stats)) {
      const today = stats.day === res.today;
      out.push(
        h('p', {
          class: 'ui-day__empty',
          text: today
            ? tr("No time recorded today yet. The numbers show up as soon as an agent works with BitBuddies open.")
            : tr("Nothing recorded on this day."),
        }),
      );
      // Quota snapshots can be available even when no session has worked today.
      if (stats.day === res.today) out.push(usage.section);
      return out;
    }
    const canFilter = stats.hours.some(row => row.rooms !== undefined);
    const projects = rankedProjects(stats, this.rank);
    if (!projects.some(row => row.id === this.project) || !canFilter) this.project = '';
    this.projectMenu.setOptions([{ value: '', label: tr('All projects') }, ...projects.map(row => ({ value: row.id, label: row.name }))], this.project);
    this.projectMenu.setDisabled(!canFilter || projects.length === 0);
    const scope = this.hour === undefined ? tr('Full day') : (diaryHours(stats, this.project).find(row => row.t === this.hour)?.hour ?? 0) + 'h';
    const ring = stateRing(diaryScope(stats, this.project, this.hour), scope, this.state, state => {
      this.state = this.state === state ? undefined : state;
      this.renderAll('status');
    });
    out.push(h('section', { class: 'ui-diary__analytics', attrs: { id: 'ui-diary-activity' } },
      h('div', { class: 'ui-diary__chart-head' }, h('h3', { text: tr('Agent activity') }), this.projectMenu.el),
      h('div', { class: 'ui-diary__split' }, ring, this.hoursCard(res))));
    out.push(this.roomsCard(stats, canFilter));
    out.push(usage.section);
    const waits = stats.currentWait && !stats.waits.some(wait => wait.agentId === stats.currentWait?.agentId && wait.start === stats.currentWait?.start)
      ? [stats.currentWait, ...stats.waits] : stats.waits;
    out.push(this.waitsCard(waitRows(waits, timeLabel), res, provider));
    return out;
  }

  private pickProject(project: string): void {
    this.project = this.project === project ? '' : project;
    this.hour = this.state = undefined;
    this.renderAll('room');
  }

  private jumpTo(id: string): void {
    const heading = this.el.querySelector<HTMLElement>('#' + id);
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  private card(key: string, title: string, sub: string, table?: TableKey) {
    return dayReportCard(key, title, sub, table ? {
      kind: table,
      table: this.charts.showsTable(table),
      flip: () => {
        this.charts.switchTable(table);
        this.renderAll();
      },
    } : undefined);
  }

  private hoursCard({ stats, serverTime }: DayStatsResponse): HTMLElement {
    const { el, body, showTable } = this.card('hours', tr("By hour"), tr("Agent time in each hour of the day"), 'hours');
    const hours = diaryHours(stats, this.project);
    const allHours = () => { this.hour = this.state = undefined; this.renderAll('hour'); };
    body.append(h('button', { type: 'button', class: 'ui-btn ui-diary__all-hours', text: tr('Full day'),
      attrs: { 'aria-pressed': String(this.hour === undefined), 'data-focus-key': 'hour:all' }, on: { click: allHours } }));
    body.append(...hourComparison(hours, serverTime, this.ctx.isNarrow(), {
      table: showTable, tip: this.chartTip, visible: ALL_VISIBLE, selection: { hour: this.hour, select: hour => {
        this.hour = this.hour === hour ? undefined : hour;
        this.state = undefined;
        this.renderAll('hour');
      } },
    }));
    const selected = hours.find(row => row.t === this.hour);
    if (selected) body.append(h('p', { class: 'ui-diary__hour-readout' },
      h('strong', { text: `${selected.hour}h · ` }), statusSummary(selected.ms)));
    return el;
  }

  private roomsCard(stats: DayStatsResponse['stats'], canFilter: boolean): HTMLElement {
    const { el, body, showTable } = this.card('rooms', tr("By project"), tr("Agent time by project"), 'rooms');
    if (showTable) {
      body.append(projectComparison(stats.rooms, { table: true, tip: this.chartTip, visible: new Set(TIMED_STATUSES) }));
      return el;
    }
    const rows = rankedProjects(stats, this.rank);
    const max = Math.max(1, ...rows.map(row => row.ms[this.rank]));
    for (const button of this.rankControl.querySelectorAll('button')) button.setAttribute('aria-checked', String(button.dataset.metric === this.rank));
    body.append(this.rankControl, h('div', { class: 'ui-diary__rank' }, ...rows.map(row => h('button', {
      type: 'button', class: 'ui-btn ui-diary__rank-row',
      attrs: { 'data-focus-key': 'room:' + row.id, 'aria-pressed': String(this.project === row.id), disabled: !canFilter },
      on: { click: () => { this.pickProject(row.id); this.jumpTo('ui-diary-activity'); } },
    }, h('span', { class: 'ui-diary__chart-head' }, h('strong', { text: row.name }), h('span', { text: formatAgentTime(row.ms[this.rank]) })),
    h('span', { class: 'ui-diary__track', attrs: { 'aria-hidden': 'true' } },
      h('i', { class: 'ui-diary__rank-fill', style: `width:${row.ms[this.rank] / max * 100}%;background:var(--day-${this.rank})` }))))));
    return el;
  }

  private waitsCard(rows: ReturnType<typeof waitRows>, { stats }: DayStatsResponse, provider: ReturnType<typeof readDayAccounts>['provider']): HTMLElement {
    const { el, body } = this.card('waits', tr("Longest waits"), tr("Time each agent spent waiting for your decision"));
    body.append(dayWaitList(rows, stats.accounts, provider));
    return el;
  }

  private stopConsumption(): void {
    this.consumptionObserver?.disconnect();
    this.consumptionObserver = undefined;
    for (const circuit of this.circuits) circuit.close();
    this.circuits = [];
  }

  private watchConsumption(): void {
    const section = this.content.querySelector<HTMLElement>('.ui-diary__subscriptions');
    if (!section || this.consumptionSeen) return;
    const play = () => {
      this.consumptionObserver?.disconnect();
      this.consumptionSeen = true;
      animateFills(section, '.ui-diary__session-fill', 550);
      section.querySelector('.ui-diary__slices')?.animate(
        [{ '--day-sweep': '0deg' }, { '--day-sweep': '360deg' }], { duration: 840, easing: 'ease-out' });
      for (const circuit of this.circuits) circuit.open(section, () => this.el.open);
    };
    if (typeof IntersectionObserver !== 'function') { play(); return; }
    this.consumptionObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting) && section.isConnected) play();
    }, { root: this.content.closest('.bb-scroll__viewport'), threshold: .12 });
    this.consumptionObserver.observe(section);
  }

}
