import './popup-shell.css';

/** The office window from Identity R03. Replay uses the same shell without blocking the map. */
export class PopupShell {
  private motion?: Animation;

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

  show(): void {
    if (this.el.open) return;
    if (this.modal) {
      if (typeof this.el.showModal === 'function') this.el.showModal();
      else this.el.setAttribute('open', '');
    } else if (typeof this.el.show === 'function') {
      this.el.show();
    } else {
      this.el.setAttribute('open', '');
    }
    const motion = this.play([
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
    if (immediate || typeof this.el.animate !== 'function') {
      this.reset();
      finishClose();
      return;
    }
    if (this.el.dataset.closing) return;
    // Sample the current pose so closing during the entrance does not jump.
    const { transform, opacity } = getComputedStyle(this.el);
    this.el.dataset.closing = 'true';
    const motion = this.play([
      { transform, opacity },
      { transform: 'translateY(4px) scale(.98)', opacity: 0 },
    ], 125);
    if (!motion) {
      this.reset();
      finishClose();
      return;
    }
    void motion.finished.then(() => {
      if (this.motion !== motion) return;
      finishClose();
      this.reset();
    }, () => {});
  }

  private play(frames: Keyframe[], duration: number): Animation | undefined {
    this.motion?.cancel();
    if (typeof this.el.animate !== 'function') {
      this.motion = undefined;
      return undefined;
    }
    return this.motion = this.el.animate(frames, { duration, fill: 'both' });
  }

  private reset(): void {
    this.motion?.cancel();
    this.motion = undefined;
    delete this.el.dataset.closing;
  }
}
