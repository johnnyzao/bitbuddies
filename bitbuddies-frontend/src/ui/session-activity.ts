import { intlLocale, tr } from '../../../shared/i18n';
import type { AgentInfo } from '../../../shared/types';
import { h, KeyedList, setAttr, setHidden, setStyleVar, setText } from './dom';
import { formatAgentHours } from './format';
import { activityHourMs, activityMotion, activitySelection, activityStates, chartPlot, decodeActivityHours,
  demoActivityHours, plotDuration, totalActivity, type ActivityHour, type Plot, type PlotClip } from './session-activity-model';

const labels = [tr('Working'), tr('Waiting on you'), tr('Waiting on shell'), tr('Idle')];
const percent = new Intl.NumberFormat(intlLocale(), { style: 'percent', maximumFractionDigits: 1 });
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k,v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};
const range = (hour: ActivityHour, showDate: boolean) => `${showDate ? `${hour.day} · ` : ''}${hour.from}–${hour.to}`;
const emptyPlot = (): Plot => ({ shares: [0,0,0,0], offsets: [0,0,0,0], growth: [], lift: 0 });
const refreshDelay = 30_000;

type Mode = 'live' | 'mock' | 'replay';
type Session = { id: string; session: string; start: number; now: number; current: boolean; mode: Mode };

export class SessionActivity {
  private readonly hub = h('strong', { text: '—' });
  private readonly hubHint = h('span');
  private readonly hubCopy = h('div', { class: 'ui-session-plot__hub' }, this.hub, this.hubHint);
  private readonly graphic = svg('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' });
  private readonly ring = h('div', { class: 'ui-session-plot__ring' }, this.graphic, this.hubCopy);
  private readonly arcs = activityStates.map((state,i) => {
    const circle = svg('circle', { class: `ui-session-plot__arc is-${state}`, cx:'60', cy:'60', r:'47', pathLength:'100', 'stroke-width':'13', 'stroke-dasharray':'0 100', fill:'none' });
    circle.addEventListener('click', () => this.chooseState(i));
    return circle;
  });
  private readonly spark = svg('rect', { class:'ui-session-plot__spark', width:'3.5', height:'3.5' });
  private readonly legend = activityStates.map((state,i) => {
    const time = h('b', { text: '—' });
    const element = h('button', { type:'button', class:'ui-session-plot__legend-item', attrs:{'aria-pressed':false}, on:{click: () => this.chooseState(i)} },
      h('i', { class:`is-${state}`, attrs:{ 'aria-hidden':true } }), h('span', { text:labels[i] }), time);
    return { element, time };
  });
  private readonly scope = h('span', { class:'ui-session-plot__scope' });
  private readonly notice = h('p', { class:'ui-session-plot__caption', role:'status' });
  private readonly reset = h('button', { class:'ui-btn ui-session-plot__reset', type:'button', text:tr('Full session'), on:{click: () => this.chooseHour(null)} });
  private readonly strip = h('div', { class:'ui-session-plot__hours', role:'group', attrs:{'aria-label':tr('Activity by hour')} });
  private readonly hoursBox = h('div', { hidden:true },
    h('div', { class:'ui-session-plot__heading' }, h('strong', {text:tr('By hour')}), this.reset),
    h('div', { class:'ui-session-plot__histogram' },
      h('div', { class:'ui-session-plot__axis', attrs:{'aria-hidden':true} }, h('span', {text:formatAgentHours(activityHourMs)}), h('span', {text:'0'})), this.strip));
  readonly el = h('div', { class:'ui-session-plot', attrs:{'data-session-activity':true} },
    h('div', { class:'ui-session-plot__heading' }, h('strong', {text:tr('Session activity')}), this.scope),
    h('div', { class:'ui-session-plot__dial' }, this.ring, h('div', {class:'ui-session-plot__legend'}, ...this.legend.map(item => item.element))),
    this.hoursBox, this.notice);
  private readonly bars = new KeyedList<ActivityHour, HTMLButtonElement>(this.strip, {
    key: hour => String(hour.at), animate:false,
    create: hour => h('button', { type:'button', class:'ui-session-plot__hour', attrs:{ 'data-hour':hour.at }, on:{click:() => this.chooseHour(hour.at)} },
      h('span', { class:'ui-session-plot__well', attrs:{'aria-hidden':true} },
        h('span', { class:'ui-session-plot__stack' }, ...activityStates.map(state => h('i', { class:`is-${state}` }))),
        h('i', { class:'ui-session-plot__hour-accent' })), h('span', { class:'ui-session-plot__hour-title' })),
    update: (element,hour) => {
      const time = this.showDates ? `${hour.day.slice(5)} · ${hour.from}` : hour.from;
      setText(element.lastElementChild!, time);
      setAttr(element,'aria-label',`${range(hour,this.showDates)} · ${labels.map((label,i)=>`${label}: ${formatAgentHours(hour.ms[i])}`).join(', ')}`);
      element.querySelectorAll<HTMLElement>('.ui-session-plot__stack > i').forEach((band,i) => setStyleVar(band,'--height',`${100 * hour.ms[i] / activityHourMs}%`));
    },
  });
  private visible = false;
  private session?: Session;
  private key = '';
  private hours: ActivityHour[] = [];
  private showDates = false;
  private hour: number | null = null;
  private state = -1;
  private drawn = emptyPlot();
  private raf = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private request?: AbortController;
  private status: 'pending' | 'ready' | 'error' = 'pending';

  constructor() {
    this.graphic.append(svg('circle', {class:'ui-session-plot__track', cx:'60',cy:'60',r:'47','stroke-width':'13',fill:'none'}), ...this.arcs, this.spark);
    this.sync();
    new IntersectionObserver(([record]) => {
      this.visible = record.isIntersecting && this.el.isConnected;
      if (this.visible) this.schedule(0);
      else if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined; }
    }, { threshold: .12 }).observe(this.ring);
    this.strip.addEventListener('keydown', event => {
      const buttons = Array.from(this.strip.querySelectorAll('button'));
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (index < 0) return;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : event.key === 'ArrowLeft' ? Math.max(0,index - 1) : event.key === 'ArrowRight' ? Math.min(buttons.length - 1,index + 1) : null;
      if (next === null) return;
      event.preventDefault();
      buttons[next]?.focus();
    });
  }

  setAgent(agent: AgentInfo, current: boolean, mode: Mode, now: number): void {
    const key = JSON.stringify([agent.id,agent.account,agent.sessionId,mode]);
    if (key !== this.key) {
      this.resetSession();
      this.key = key;
      this.session = { id:agent.id, session:agent.sessionId, start:agent.startedAt, now, current, mode };
      this.sync();
      if (this.visible) this.schedule(0);
    } else if (this.session) {
      const departed = this.session.current && !current;
      this.session.current = current;
      this.session.now = now;
      if (departed) {
        this.request?.abort();
        this.request = undefined;
        if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined; }
        this.sync();
      }
    }
  }

  resetSession(): void {
    if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined; }
    this.request?.abort();
    this.request = undefined;
    cancelAnimationFrame(this.raf);
    this.session = undefined;
    this.key = '';
    this.hours = [];
    this.bars.clear();
    this.hour = null;
    this.state = -1;
    this.status = 'pending';
    this.drawn = emptyPlot();
    this.paint(this.drawn,0,0);
  }

  private schedule(wait: number): void {
    if (!this.visible || !this.el.isConnected || this.timer !== undefined || this.request || !this.session?.current || this.session.mode === 'replay') return;
    this.timer = setTimeout(() => { this.timer = undefined; void this.read(); }, wait);
  }

  private async read(): Promise<void> {
    const subject = this.session;
    if (!subject?.current || !this.visible || subject.mode === 'replay') return;
    const request = new AbortController();
    this.request = request;
    try {
      let hours: ActivityHour[];
      if (subject.mode === 'mock') hours = demoActivityHours(subject.start,subject.now);
      else {
        const path = `/api/stats/session/${encodeURIComponent(subject.id)}?${new URLSearchParams({session:subject.session})}`;
        const response = await fetch(path, { cache:'no-store', signal:request.signal });
        if (!response.ok && response.status !== 404) throw new Error(String(response.status));
        hours = response.ok ? decodeActivityHours(await response.json()) : [];
      }
      if (this.request !== request || !subject.current) return;
      this.status = 'ready';
      if (JSON.stringify(this.hours) === JSON.stringify(hours)) { this.sync(); return; }
      const entering = this.hours.length === 0;
      this.hours = hours;
      if (!hours.some(hour => hour.at === this.hour)) this.hour = null;
      this.showDates = hours[0]?.day !== hours.at(-1)?.day;
      this.bars.sync(hours);
      this.sync();
      if (entering && hours.length) {
        if (this.visible) this.animate('open');
        else this.paint(this.target(),0,0);
        // The latest recorded hour is the useful end of a long scroller.
        this.strip.scrollLeft = this.strip.scrollWidth;
      } else {
        cancelAnimationFrame(this.raf);
        this.paint(this.target(),0,0);
      }
    } catch {
      if (this.request !== request) return;
      this.status = 'error';
      this.sync();
    } finally {
      if (this.request === request) {
        this.request = undefined;
        this.schedule(refreshDelay);
      }
    }
  }

  private chooseHour(hour: number | null): void {
    if (!this.hours.length) return;
    this.hour = this.hour === hour ? null : hour;
    this.state = -1;
    this.sync();
    this.animate('hour');
  }

  private chooseState(state: number): void {
    if (!this.hours.length) return;
    this.state = this.state === state ? -1 : state;
    this.sync();
    this.animate('state');
  }

  private sync(): void {
    const known = this.hours.length !== 0;
    const ms = activitySelection(this.hours,this.hour);
    const total = totalActivity(ms);
    const selected = this.hours.find(hour => hour.at === this.hour);
    const caption = selected ? range(selected,this.showDates) : tr('Full session');
    setText(this.scope, known ? caption : '');
    setText(this.hub, !known ? '—' : this.state < 0 ? formatAgentHours(total) : percent.format(total ? ms[this.state] / total : 0));
    setText(this.hubHint, known && this.state >= 0 ? labels[this.state] : tr('Observed time'));
    setHidden(this.hoursBox,!known);
    this.reset.setAttribute('aria-pressed',String(this.hour === null));
    this.legend.forEach(({element,time},i) => {
      element.disabled = !known;
      setAttr(element,'aria-pressed',String(i === this.state));
      setText(time,known ? formatAgentHours(ms[i]) : '—');
    });
    for (const hour of this.hours) this.bars.get(String(hour.at))?.setAttribute('aria-pressed',String(hour.at === this.hour));
    const description = known ? (this.state < 0 ? tr('{0} recorded', [formatAgentHours(total)]) : `${labels[this.state]} · ${formatAgentHours(ms[this.state])}`)
      : this.session?.mode === 'replay' ? tr('Session activity is not available during replay.')
      : this.status === 'error' ? tr('Could not load session activity.')
      : this.session?.current && this.status === 'pending' ? tr('Loading session activity…') : tr('No activity has been recorded for this session.');
    setText(this.notice,description);
  }

  private target(): Plot { return chartPlot(activitySelection(this.hours,this.hour), this.state, this.hours.length); }

  private animate(kind: PlotClip): void {
    cancelAnimationFrame(this.raf);
    const from = this.drawn, target = this.target();
    const started = performance.now();
    const step = (at: number) => {
      const elapsed = Math.min(plotDuration[kind],Math.max(0,at - started));
      const since = Math.max(0, Math.min(1, (elapsed - 20) / 720));
      const hit = Math.min(1,elapsed / 180);
      this.paint(activityMotion(kind,elapsed,from,target), kind === 'open' ? Math.sin(Math.PI * since) * .8 : 0,
        kind === 'hour' ? Math.sin(Math.PI * hit) * .7 : 0);
      if (elapsed < plotDuration[kind]) this.raf = requestAnimationFrame(step);
    };
    step(started);
  }

  private paint(model: Plot, spark: number, accent: number): void {
    this.drawn = model;
    let start = 0;
    this.arcs.forEach((arc,i) => {
      const share = model.shares[i];
      const angle = (start + share / 2) * Math.PI * 2 - Math.PI / 2;
      setAttr(arc,'stroke-dasharray',`${share * 100} 100`);
      setAttr(arc,'stroke-dashoffset',String(-start * 100));
      setAttr(arc,'transform',`translate(${Math.cos(angle) * model.offsets[i]} ${Math.sin(angle) * model.offsets[i]}) rotate(-90 60 60)`);
      start += share;
    });
    const angle = (Math.min(start,.998)) * Math.PI * 2 - Math.PI / 2;
    setAttr(this.spark,'x',String(58.25 + 47 * Math.cos(angle)));
    setAttr(this.spark,'y',String(58.25 + 47 * Math.sin(angle)));
    setAttr(this.spark,'opacity',String(start > 0 ? spark : 0));
    setStyleVar(this.hubCopy,'--lift',`${model.lift}px`);
    this.hours.forEach((hour,i) => {
      const column = this.bars.get(String(hour.at));
      if (!column) return;
      setStyleVar(column,'--growth',String(model.growth[i] ?? 1));
      setStyleVar(column,'--accent',String(hour.at === this.hour ? accent : 0));
    });
  }
}
