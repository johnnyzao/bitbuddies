import { tr } from '../../../shared/i18n';
import { h, setAttr } from './dom';
import { attachSegmentedMotion } from './component-motion';

export const SPEEDS = [60, 180, 600] as const;
export type Speed = (typeof SPEEDS)[number];
const defaultSpeed: Speed = 180;
const direction = new Map([
  ['ArrowLeft', -1], ['ArrowUp', -1], ['ArrowRight', 1], ['ArrowDown', 1],
]);

/** Navigation belongs to the radio group, not the office camera or the recording clock. */
export class ReplaySpeedControl {
  readonly el = h('div', { class: 'ui-seg ui-lapse__speed', role: 'radiogroup', attrs: { 'aria-label': tr("Speed") } });
  private readonly buttons: HTMLButtonElement[];
  private readonly motion: () => void;
  private at = SPEEDS.indexOf(defaultSpeed);

  constructor(private readonly changed: () => void) {
    this.buttons = SPEEDS.map((speed, index) => {
      const radio = h('button', {
        class: 'ui-seg__opt', type: 'button', role: 'radio', text: `${speed}×`,
        title: tr("Replay at {0}×. One minute covers {1} h of office time.", [speed, speed / 60]),
        attrs: { 'aria-checked': 'false' },
        on: {
          click: () => this.choose(index, false),
          keydown: event => {
            const step = direction.get(event.key);
            if (step === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            this.choose((index + step + SPEEDS.length) % SPEEDS.length, true);
          },
        },
      });
      this.el.append(radio);
      return radio;
    });
    this.motion = attachSegmentedMotion(this.el);
    this.sync();
  }

  get value(): Speed { return SPEEDS[this.at]; }

  sync(): void {
    for (const [index, button] of this.buttons.entries()) {
      const selected = this.at === index;
      setAttr(button, 'aria-checked', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    this.motion();
  }

  private choose(index: number, focus: boolean): void {
    this.at = index;
    this.sync();
    if (focus) this.buttons[index].focus();
    this.changed();
  }
}
