import type { Rect } from '../art/api';
import type { OfficeSurfaceWorld } from '../world';
import { WALL_PANEL_CLOSE_MS, WALL_PANEL_EASING, WALL_PANEL_OPEN_MS, wallPanelFrames } from './wall-panel-motion';
import './popup-shell.css';

export type PopupOrigin = { rect: Rect; approach: OfficeSurfaceWorld['approach'] };

/** The office window from Identity R03. Replay uses the same shell without blocking the map. */
export class PopupShell {
  private motion?: Animation;
  private origin?: Rect;
  private returnCamera?: (duration: number) => void;

  constructor(
    private readonly el: HTMLDialogElement,
    dismiss: () => void,
    private readonly modal = true,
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
    let motion: Animation | undefined;
    if (origin && typeof this.el.animate === 'function') {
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
    if (immediate || typeof this.el.animate !== 'function' || (this.origin && this.motion && !this.el.dataset.closing)) {
      this.returnCamera?.(0);
      this.reset();
      this.clearOrigin();
      finishClose();
      return;
    }
    if (this.el.dataset.closing) return;
    this.el.dataset.closing = 'true';
    let motion: Animation | undefined;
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

  private setSurfaceVeil(duration: number): void {
    this.el.dataset.surface = '';
    this.el.style.setProperty('--bb-popup-surface-duration', `${duration}ms`);
  }

  private clearOrigin(): void {
    this.origin = this.returnCamera = undefined;
    delete this.el.dataset.surface;
    this.el.style.removeProperty('--bb-popup-surface-duration');
  }

  private play(frames: Keyframe[], duration: number, easing?: string): Animation | undefined {
    this.motion?.cancel();
    if (typeof this.el.animate !== 'function') {
      this.motion = undefined;
      return undefined;
    }
    return this.motion = this.el.animate(frames, { duration, fill: 'both', easing });
  }

  private reset(): void {
    this.motion?.cancel();
    this.motion = undefined;
    delete this.el.dataset.closing;
  }
}
