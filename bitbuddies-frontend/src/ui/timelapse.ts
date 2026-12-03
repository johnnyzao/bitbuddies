// The archive drives the office clock while the live feed stays connected underneath.
import { dayKey } from '../../../shared/timeline';
import { BUCKET_MS, type TimelineReplay, type TimelineDayInfo } from '../net/timeline';
import type { WorldPlayback } from '../world/api';
import { animScale } from '../world/playback';
import type { UiComponent, UiContext } from './context';
import { attachRangeMotion, ChoiceMenu } from './component-motion';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom';
import { pixelIcon } from './icons';
import { PopupShell } from './popup-shell';
import { ReplayTrack } from './replay-track';
import { ReplayDayChoices, ReplayReadout, replayTimeLabel as hhmm } from './replay-readout';
import { ReplayPresentation } from './replay-presentation';
import { ReplaySpeedControl, type Speed } from './replay-speed-control';
import { ReplayScrub, TimelineCursor, TimelapseSession } from './timelapse-session';
import { tr } from '../../../shared/i18n';

export { hourTicks } from './replay-track';

export { SPEEDS, type Speed } from './replay-speed-control';
export { dayLabel } from './replay-readout';

/** Keyboard step in the timeline (arrows): 1 min. */
const STEP_S = 60;

export const TIMELAPSE_ICONS = {
  // Approved rewind arrow and play marker, drawn on the native 16 px grid.
  timelapse: pixelIcon([
    '................',
    '....######......',
    '...########.....',
    '.........###....',
    '...........##...',
    '....#......##...',
    '...##.....##....',
    '..#########.....',
    '.########.......',
    '..###....#......',
    '...##....###....',
    '....#....#####..',
    '.........###....',
    '.........#......',
    '................',
    '................',
  ], undefined, undefined, 1),
  play: pixelIcon(['##......', '####....', '######..', '########', '######..', '####....', '##......']),
  pause: pixelIcon(['###..###', '###..###', '###..###', '###..###', '###..###', '###..###', '###..###']),
  peak: pixelIcon(['#####', '.###.', '..#..']),
};

type ViewState =
  | { phase: 'idle' | 'ready' }
  | { phase: 'loading' | 'empty' | 'error'; message: string };

export class TimelapsePlayer implements UiComponent {
  readonly el: HTMLDialogElement;
  readonly badge: HTMLElement;
  readonly vignette: HTMLElement;
  private readonly shell: PopupShell;

  private open = false;
  /** Last value recorded in --lapse-h (-1 = still none). */
  private lapseH = -1;
  private state: ViewState = { phase: 'idle' };
  private days: TimelineDayInfo[] = [];
  private readonly archive = new TimelapseSession();
  private replay: TimelineReplay | null = null;
  private readonly presentation: ReplayPresentation;
  private get active(): boolean { return this.presentation.active; }
  private readonly cursor = new TimelineCursor();
  private readonly speedSelector: ReplaySpeedControl;
  private get speed(): Speed { return this.speedSelector.value; }
  private includeDemo = true;
  private raf = 0;
  private readonly drag = new ReplayScrub();
  private readonly replayTrack: ReplayTrack;
  private readonly readout = new ReplayReadout();
  private readonly playback: WorldPlayback = {
    clock: () => this.cursor.time,
    scale: () => (this.cursor.running ? animScale(this.speed) : 0),
  };

  private playBtn: HTMLButtonElement;
  private readonly dayMenu: ChoiceMenu;
  private readonly dayChoices: ReplayDayChoices;
  private showsPause = false;
  private demoBtn: HTMLButtonElement;
  private msgEl: HTMLElement;
  private track: HTMLElement;
  private range: HTMLInputElement;

  constructor(private ctx: UiContext) {
    this.playBtn = iconButton(TIMELAPSE_ICONS.play, tr("Play"), () => this.togglePlay(), 'ui-lapse__play');
    this.dayMenu = new ChoiceMenu('ui-lapse-day', tr("Recorded day"), [], (day) => void this.loadDay(day), { placement: 'up' });
    this.dayMenu.el.classList.add('ui-lapse__day');
    this.dayChoices = new ReplayDayChoices(this.dayMenu);
    this.speedSelector = new ReplaySpeedControl(() => this.ctx.invalidate());
    this.demoBtn = h(
      'button',
      { class: 'ui-btn ui-btn--sm ui-lapse__demo', type: 'button', text: tr("Demo"), title: tr("Include demo sessions in this day's totals."), hidden: true },
    );
    this.demoBtn.addEventListener('click', () => {
      this.includeDemo = !this.includeDemo;
      if (this.active) this.seek(this.cursor.time);
      this.ctx.invalidate();
    });
    const liveBtn = h('button', { class: 'ui-btn ui-btn--sm ui-lapse__live', type: 'button', title: tr("Back to live (L)") }, h('span', { class: 'ui-lapse__live-dot', attrs: { 'aria-hidden': 'true' } }), tr("Back to live"));
    liveBtn.addEventListener('click', () => this.close());

    const chart = h('canvas', { class: 'ui-lapse__chart', attrs: { 'aria-hidden': 'true' } });
    this.range = h('input', { class: 'ui-lapse__range', type: 'range', attrs: { min: 0, max: 0, step: STEP_S, value: 0, 'aria-label': tr("Playback position") } });
    this.range.addEventListener('input', () => this.scrub(this.rangeTime(), false));
    this.range.addEventListener('change', () => this.scrub(this.rangeTime(), true));
    attachRangeMotion(this.range, this.readout.time, true);
    this.range.addEventListener('keydown', (e) => {
      if (e.key === ' ') {
        e.preventDefault();
        this.togglePlay();
      }
    });
    const peaks = h('div', { class: 'ui-lapse__peaks' });
    const ticks = h('div', { class: 'ui-lapse__ticks', attrs: { 'aria-hidden': 'true' } });
    this.replayTrack = new ReplayTrack({
      root: ctx.root, chart, peaks, ticks, peakIcon: TIMELAPSE_ICONS.peak, timeLabel: hhmm,
      peakLabel: peak => tr("Peak at {0}: {1} {2}", [hhmm(peak.at), peak.working, peak.working === 1 ? tr("agent working") : tr("agents working")]),
      seek: at => { this.seek(at); ctx.invalidate(); },
    }, BUCKET_MS);
    this.track = h('div', { class: 'ui-lapse__track' }, chart, peaks, this.range);
    this.msgEl = h('p', { class: 'ui-lapse__msg', role: 'status', hidden: true });

    this.el = h(
      'dialog',
      { class: 'ui-lapse', attrs: { id: 'ui-timelapse', 'aria-label': tr("Day timelapse") } },
      h(
        'div',
        { class: 'ui-lapse__row' },
        this.playBtn,
        h('div', { class: 'ui-lapse__clock' }, this.readout.time, this.readout.duration),
        this.dayMenu.el,
        h('span', { class: 'ui-lapse__grow' }),
        this.speedSelector.el,
        this.demoBtn,
        liveBtn,
      ),
      this.msgEl,
      h('div', { class: 'ui-lapse__timeline' }, this.track, ticks),
    );
    this.shell = new PopupShell(this.el, () => this.close(), false);
    liveBtn.autofocus = true;
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        this.close();
      }
    });

    this.badge = this.readout.badge;
    this.vignette = h('div', { class: 'ui-lapse-vignette', hidden: true, attrs: { 'aria-hidden': 'true' } });
    this.presentation = new ReplayPresentation(ctx.root, [this.badge, this.vignette]);

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => this.replayTrack.render(this.replay,this.includeDemo,true)).observe(this.track);
      new ResizeObserver(() => this.syncHeight()).observe(this.el);
    }
  }

  /**
   * Height of the bar for the warnings (.ui-toasts) to be above it during the replay; 0 with the bar closed.
   * Called by ResizeObserver (open and close also change the size), not each render: in the replay render it
   * rotates to every frame, and measuring would force the layout of the page. The variable is only re-recorded
   * when it changes.
   */
  private syncHeight(): void {
    const h = this.open ? this.el.offsetHeight : 0;
    if (h === this.lapseH) return;
    this.lapseH = h;
    this.ctx.root.style.setProperty('--lapse-h', `${h}px`);
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** Replayed instant (the same as the seal and the world), or live null. */
  get replayTime(): number | null {
    return this.active ? this.cursor.time : null;
  }

  toggle(): void {
    if (this.open) this.close();
    else void this.show();
  }

  /** Open the bar, search the recorded days and start playing the latest (today, if any). */
  async show(): Promise<void> {
    if (this.open || this.el.open) return;
    this.open = true;
    this.state = { phase: 'loading', message: tr("Loading recorded days…") };
    this.shell.show();
    this.ctx.invalidate();
    const available = await this.archive.open();
    if (!this.open || !available.applies()) return;
    if ('error' in available) {
      this.state = { phase: 'error', message: tr("The server did not return the recording.") };
      console.warn('[timelapse]', available.error);
      this.ctx.invalidate();
      return;
    }
    const { dates } = available;
    this.days = dates.days;
    const [recent] = dates.days;
    if (!recent) {
      this.state = {
        phase: 'empty',
        message: dates.recording
          ? tr("Nothing recorded yet: BitBuddies records the office while it's running. Check back in a bit.")
          : tr("Recording is off on this server (BITBUDDIES_TIMELINE=0) and there are no recorded days."),
      };
      this.ctx.invalidate();
      return;
    }
    const today = dayKey(Date.now());
    await this.loadDay(dates.days.find(date => date.day === today)?.day ?? recent.day, true);
  }

  /** Close the bar and come back live. */
  close(): void {
    if (!this.open) return;
    this.open = false;
    this.dayMenu.close(false, true);
    this.shell.close();
    this.archive.close();
    this.exit();
    this.state = { phase: 'idle' };
    this.ctx.invalidate();
    this.ctx.announce(tr("Back to the live office."));
  }

  render(): void {
    if (!this.open) return;

    const r = this.replay;
    const ready = this.state.phase === 'ready' && !!r;
    const message = 'message' in this.state ? this.state.message : '';
    setHidden(this.msgEl, !message);
    setText(this.msgEl, message);
    this.el.classList.toggle('is-loading', this.state.phase === 'loading');
    this.playBtn.disabled = !ready;
    this.range.disabled = !ready;
    this.dayMenu.setDisabled(!this.days.length);

    if (this.showsPause !== this.cursor.running) {
      this.showsPause = this.cursor.running;
      this.playBtn.innerHTML = this.showsPause ? TIMELAPSE_ICONS.pause : TIMELAPSE_ICONS.play;
    }
    const playLabel = this.cursor.running ? tr("Pause") : r && this.cursor.time >= r.to ? tr("Play again") : tr("Play");
    setAttr(this.playBtn, 'aria-label', playLabel);
    setTitle(this.playBtn, tr("{0} (Space on the timeline)", [playLabel]));
    this.speedSelector.sync();
    setHidden(this.demoBtn, !(r?.hasDemo && r.hasReal));
    this.demoBtn.classList.toggle('is-on', this.includeDemo);
    setAttr(this.demoBtn, 'aria-pressed', String(this.includeDemo));

    this.dayChoices.render(this.days, r?.day);
    if (r) this.readout.syncRange(r, this.range);
    this.replayTrack.render(r, this.includeDemo);
    this.renderClock();
  }

  private async loadDay(day: string, autoplay = false): Promise<void> {
    const resume = this.cursor.running || autoplay;
    this.drag.cancel();
    this.pause();
    const loaded = await this.archive.select(day, () => {
      this.state = { phase: 'loading', message: tr("Loading the day…") };
      this.ctx.invalidate();
    });
    if (!this.open || !loaded?.applies()) return;
    if (loaded.kind === 'failed') {
      this.state = { phase: 'error', message: tr("Couldn't load this day.") };
      console.warn('[timelapse]', loaded.error);
      this.ctx.invalidate();
      return;
    }
    const { replay } = loaded;
    if (replay.empty) {
      this.state = { phase: 'empty', message: tr("No recording for this day.") };
      this.ctx.invalidate();
      return;
    }
    this.replay = replay;
    // Only demonstration on the day (e.g. GIF generator): shows; with real agents, they first.
    this.includeDemo = !replay.hasReal;
    this.state = { phase: 'ready' };
    this.seek(replay.from);
    if (resume) this.play();
    this.ctx.invalidate();
  }

  // ----------------------------------------------------------------

  private togglePlay(): void {
    if (this.cursor.running) this.pause();
    else this.play();
    this.ctx.invalidate();
  }

  private play(): void {
    const r = this.replay;
    if (!r || this.cursor.running) return;
    if (this.cursor.time >= r.to) this.seek(r.from);
    this.cursor.start(performance.now());
    this.raf ||= requestAnimationFrame(this.loop);
  }

  private pause(): void {
    this.cursor.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    // Last exact point for the interface (the break freezes the world in it).
    if (this.active) this.push();
  }

  /** Play clock: with the tab hides rAF for and playback waits together. */
  private loop = (): void => {
    this.raf = 0;
    const r = this.replay;
    if (!this.cursor.running || !r) return;
    const { publish, ended } = this.cursor.frame(performance.now(), this.speed, r.to);
    if (publish) this.push();
    this.renderClock();
    if (ended) {
      this.cursor.running = false;
      this.ctx.announce(tr("End of this day's recording."));
      this.ctx.invalidate();
      return;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  /** Snapshot from the current instant to the store (the first turns on the replay mode; the world applies on time). */
  private push(): void {
    const r = this.replay;
    if (!r) return;
    r.moveTo(this.cursor.time);
    this.ctx.store.pushReplay(r.snapshot(this.cursor.time, { includeDemo: this.includeDemo }));
  }

  /** Jump to `t`: restart the world (everyone already in place) and publish the state of that instant. */
  private seek(t: number): void {
    const r = this.replay;
    if (!r) return;
    this.cursor.move(t, r.from, r.to, performance.now());
    this.presentation.enter();
    this.ctx.world.setPlayback?.(this.playback);
    this.push();
    this.renderClock();
  }

  private scrub(t: number, final: boolean): void {
    const recording = this.replay;
    if (!recording || this.state.phase !== 'ready') return;
    this.cursor.time = t;
    this.renderClock();
    this.drag.submit(final, () => {
      if (this.replay === recording) this.seek(this.cursor.time);
    });
  }

  private exit(): void {
    this.drag.cancel();
    this.pause();
    const releaseLive = this.presentation.leave();
    this.replay = null;
    if (!releaseLive) return;
    this.ctx.world.setPlayback?.(null);
    this.ctx.store.stopReplay();
  }

  private rangeTime(): number {
    return this.readout.timeAt(this.replay?.from ?? 0, this.range);
  }

  private renderClock(): void {
    this.replay?.moveTo(this.cursor.time);
    this.readout.paint(this.replay, this.cursor.time, this.range, this.track);
  }
}
