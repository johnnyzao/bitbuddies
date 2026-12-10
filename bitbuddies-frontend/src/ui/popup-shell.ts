import type { Rect } from '../art/api';
import type { OfficeSurfaceWorld } from '../world';
import {
  shrinkFrame, UNFOLD_CONTENT_FRAMES, UNFOLD_DIVE, UNFOLD_FADE_MS, UNFOLD_PANEL_DELAY_MS,
  UNFOLD_PANEL_EASING, UNFOLD_SHRINK_MS, unfoldFrames, WALL_PANEL_CLOSE_MS, WALL_PANEL_EASING, WALL_PANEL_OPEN_MS, wallPanelFrames,
} from './wall-panel-motion';
import './popup-shell.css';

/** Where an office surface window comes from. `track` reports where that surface is on screen right now. */
export type PopupOrigin = { rect: Rect; approach: OfficeSurfaceWorld['approach']; track?: () => Rect | null };

export type PopupShellOptions = {
  /** `unfold` dives into the office surface. `external` lets the caller drive the shell and its prop together. */
  motion?: 'wall' | 'unfold' | 'external';
  /** Window parts that fade in after the unfold and fade out before the shrink. */
  content?: () => readonly Element[];
};

/** The office window from Identity R03. Replay uses the same shell without blocking the map. */
export class PopupShell {
  private motion?: Animation;
  private origin?: Rect;
  private track?: () => Rect | null;
  private returnCamera?: (duration: number) => void;
  private contentMotion: Animation[] = [];
  private shrinkRaf = 0;

  constructor(
    private readonly el: HTMLDialogElement,
    dismiss: () => void,
    private readonly modal = true,
    private readonly options: PopupShellOptions = {},
  ) {
    el.classList.add('bb-popup');
    el.addEventListener('cancel', (event) => {
      event.preventDefault();
      dismiss();
    });
    if (!modal) return;
    const outside = (event: MouseEvent) => {
      if (event.target !== el) return false;
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
    };
    let startedOutside = false;
    el.addEventListener('pointerdown', (event) => { startedOutside = outside(event); });
    el.addEventListener('click', (event) => {
      if (startedOutside && outside(event)) dismiss();
      startedOutside = false;
    });
  }

  show(origin?: PopupOrigin): void {
    if (this.el.open) return;
    if (this.modal) {
      if (typeof this.el.showModal === 'function') this.el.showModal();
      else this.el.setAttribute('open', '');
    } else if (typeof this.el.show === 'function') {
      this.el.show();
    } else {
      this.el.setAttribute('open', '');
    }
    if (this.options.motion === 'external') return;
    let motion: Animation | undefined;
    if (origin && typeof this.el.animate === 'function' && this.options.motion === 'unfold') {
      const target = this.el.getBoundingClientRect();
      this.origin = origin.rect;
      this.track = origin.track;
      this.setSurfaceVeil(WALL_PANEL_OPEN_MS);
      this.returnCamera = origin.approach({ x: target.left + target.width / 2, y: target.top + target.height / 2 }, WALL_PANEL_OPEN_MS, UNFOLD_DIVE);
      const duration = WALL_PANEL_OPEN_MS - UNFOLD_PANEL_DELAY_MS;
      motion = this.play(unfoldFrames(origin.rect, target), duration, UNFOLD_PANEL_EASING, UNFOLD_PANEL_DELAY_MS);
      this.contentMotion = (this.options.content?.() ?? []).map(part => part.animate(UNFOLD_CONTENT_FRAMES, {
        duration, delay: UNFOLD_PANEL_DELAY_MS, fill: 'both',
      }));
    } else if (origin && typeof this.el.animate === 'function') {
      const target = this.el.getBoundingClientRect();
      this.origin = origin.rect;
      this.setSurfaceVeil(WALL_PANEL_OPEN_MS);
      this.returnCamera = origin.approach({ x: target.left + target.width / 2, y: target.top + target.height / 2 }, WALL_PANEL_OPEN_MS);
      motion = this.play(wallPanelFrames(origin.rect, target), WALL_PANEL_OPEN_MS, WALL_PANEL_EASING);
    } else motion = this.play([
      { transform: 'translateY(8px) scale(.98)', opacity: 0 },
      { offset: .72, transform: 'translateY(-1px) scale(1)', opacity: 1 },
      { transform: 'translateY(0) scale(1)', opacity: 1 },
    ], 230);
    if (!motion) return;
    void motion.finished.then(() => {
      if (this.motion === motion) this.reset();
    }, () => {});
  }

  close(immediate = false): void {
    if (!this.el.open) return;
    const finishClose = () => {
      if (typeof this.el.close === 'function') this.el.close();
      else this.el.removeAttribute('open');
    };
    // Like the planning board, an interrupted approach returns immediately.
    if (immediate || this.options.motion === 'external' || typeof this.el.animate !== 'function' || (this.origin && (this.motion || this.contentMotion.length) && !this.el.dataset.closing)) {
      this.returnCamera?.(0);
      this.reset();
      this.clearOrigin();
      finishClose();
      return;
    }
    if (this.el.dataset.closing) return;
    this.el.dataset.closing = 'true';
    let motion: Animation | undefined;
    if (this.origin && this.options.motion === 'unfold') {
      this.leaveIntoSurface(finishClose);
      return;
    }
    if (this.origin) {
      this.setSurfaceVeil(WALL_PANEL_CLOSE_MS);
      this.returnCamera?.(WALL_PANEL_CLOSE_MS);
      motion = this.play(wallPanelFrames(this.origin, this.el.getBoundingClientRect()).reverse(), WALL_PANEL_CLOSE_MS, WALL_PANEL_EASING);
    } else {
      // Sample the current pose so closing during the entrance does not jump.
      const { transform, opacity } = getComputedStyle(this.el);
      motion = this.play([
        { transform, opacity },
        { transform: 'translateY(4px) scale(.98)', opacity: 0 },
      ], 125);
    }
    if (!motion) {
      this.reset();
      this.clearOrigin();
      finishClose();
      return;
    }
    void motion.finished.then(() => {
      if (this.motion !== motion) return;
      finishClose();
      this.reset();
      this.clearOrigin();
    }, () => {});
  }

  /** Contents fade first, then the window follows the source on screen as the camera returns. */
  private leaveIntoSurface(finishClose: () => void): void {
    this.motion?.cancel();
    this.motion = undefined;
    this.setSurfaceVeil(WALL_PANEL_CLOSE_MS);
    const parts = this.options.content?.() ?? [];
    for (const animation of this.contentMotion) animation.cancel();
    this.contentMotion = parts.map(part => part.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px)' }],
      { duration: UNFOLD_FADE_MS, easing: 'ease-in', fill: 'both' },
    ));
    const fallback = this.origin;
    const done = () => {
      finishClose();
      this.reset();
      this.clearOrigin();
    };
    const fade = setTimeout(() => {
      if (!this.el.dataset.closing) return;
      const panel = this.el.getBoundingClientRect();
      this.returnCamera?.(UNFOLD_SHRINK_MS);
      this.returnCamera = undefined;
      const start = performance.now();
      const step = (now: number) => {
        if (!this.el.dataset.closing) return;
        const progress = Math.min(1, (now - start) / UNFOLD_SHRINK_MS);
        const table = this.track?.() ?? fallback;
        if (table) {
          const frame = shrinkFrame(panel, table, progress);
          this.el.style.transform = frame.transform;
          this.el.style.opacity = String(frame.opacity);
        }
        if (progress < 1) this.shrinkRaf = requestAnimationFrame(step);
        else done();
      };
      this.shrinkRaf = requestAnimationFrame(step);
    }, UNFOLD_FADE_MS);
    this.cancelLeaving = () => clearTimeout(fade);
  }

  private cancelLeaving = () => {};

  private setSurfaceVeil(duration: number): void {
    this.el.dataset.surface = '';
    this.el.style.setProperty('--bb-popup-surface-duration', `${duration}ms`);
  }

  private clearOrigin(): void {
    this.origin = this.returnCamera = this.track = undefined;
    delete this.el.dataset.surface;
    this.el.style.removeProperty('--bb-popup-surface-duration');
  }

  private play(frames: Keyframe[], duration: number, easing?: string, delay = 0): Animation | undefined {
    this.motion?.cancel();
    if (typeof this.el.animate !== 'function') {
      this.motion = undefined;
      return undefined;
    }
    return this.motion = this.el.animate(frames, { duration, delay, fill: 'both', easing });
  }

  private reset(): void {
    this.motion?.cancel();
    this.motion = undefined;
    for (const animation of this.contentMotion) animation.cancel();
    this.contentMotion = [];
    this.cancelLeaving();
    this.cancelLeaving = () => {};
    cancelAnimationFrame(this.shrinkRaf);
    this.el.style.removeProperty('transform');
    this.el.style.removeProperty('opacity');
    delete this.el.dataset.closing;
  }
}
