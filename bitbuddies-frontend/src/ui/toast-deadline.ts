type Hold = 'pointer' | 'keyboard';
type Countdown = Pick<Animation, 'cancel' | 'pause'>;
type DeadlinePort = {
  now: () => number;
  after: (milliseconds: number, done: () => void) => () => void;
  paint: (fraction: number, milliseconds: number | null) => Countdown | undefined;
  expire: () => void;
};

/** Pointer and keyboard hold independent claims on the same display time. */
export class ToastDeadline {
  private readonly holds = new Set<Hold>();
  private left: number;
  private started = 0;
  private stop: (() => void) | undefined;
  private effect: Countdown | undefined;
  private epoch = 0;
  private disposed = false;

  constructor(private readonly length: number, private readonly timer: DeadlinePort) {
    this.left = length;
  }

  restart(): void {
    this.left = this.length;
    this.schedule();
  }

  hold(source: Hold, requested: boolean): void {
    if (this.disposed || this.holds.has(source) === requested) return;
    if (requested) {
      this.holds.add(source);
      if (!this.stop) return;
      this.left = Math.max(1, this.left - (this.timer.now() - this.started));
      this.cancelAlarm();
      this.effect?.pause();
    } else {
      this.holds.delete(source);
      if (!this.holds.size) this.schedule();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cancelAlarm();
    this.effect?.cancel();
  }

  private cancelAlarm(): void {
    this.epoch++;
    this.stop?.();
    this.stop = undefined;
  }

  private schedule(): void {
    if (this.disposed) return;
    this.cancelAlarm();
    this.effect?.cancel();
    if (!Number.isFinite(this.left)) return;
    const frozen = this.holds.size > 0;
    this.effect = this.timer.paint(this.left / this.length, frozen ? null : this.left);
    if (frozen) return;
    this.started = this.timer.now();
    const epoch = this.epoch;
    this.stop = this.timer.after(this.left, () => {
      if (epoch !== this.epoch || this.disposed) return;
      this.stop = undefined;
      this.timer.expire();
    });
  }
}

export function attachToastDeadline(el: HTMLElement, progress: HTMLElement, lifetime: number, expire: () => void): ToastDeadline {
  const timer = new ToastDeadline(lifetime, {
    now: () => Date.now(),
    after: (ms, task) => {
      const handle = setTimeout(task, ms);
      return () => clearTimeout(handle);
    },
    paint: (fraction, duration) => {
      const initial = 'scaleX(' + fraction + ')';
      progress.style.transform = initial;
      if (duration === null) return;
      return progress.animate?.([{ transform: initial }, { transform: 'scaleX(0)' }], { duration, fill: 'forwards' });
    },
    expire,
  });
  el.addEventListener('mouseenter', () => timer.hold('pointer', true));
  el.addEventListener('mouseleave', () => timer.hold('pointer', false));
  el.addEventListener('focusin', () => timer.hold('keyboard', true));
  el.addEventListener('focusout', event => {
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !el.contains(next)) timer.hold('keyboard', false);
  });
  return timer;
}

export function slideOutToast(el: HTMLElement): void {
  el.classList.add('is-leaving');
  if (!el.animate) {
    el.remove();
    return;
  }
  const height = el.offsetHeight + 'px';
  const translate = (distance: number) => 'translateX(' + distance + 'px)';
  const exit = el.animate([
    { opacity: 1, transform: translate(0), height },
    { opacity: 0, transform: translate(24), height, offset: 0.6 },
    { opacity: 0, transform: translate(24), height: '0px', marginBottom: '0px' },
  ], { duration: 280, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
  exit.onfinish = () => el.remove();
}
