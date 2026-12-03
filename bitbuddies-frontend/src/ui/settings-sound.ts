// Surface for the office audio preferences.
import { SOUND_CATEGORIES, type SoundCategory } from '../audio/scheduler';
import { attachRangeMotion } from './component-motion';
import type { UiContext } from './context';
import { h, setAttr, setText } from './dom';
import type { SoundControl } from './sound';
import { preferenceSwitch } from './preference-switch';
import { soundEdit, volumeDisplay } from './sound-settings-model';
import { tr } from '../../../shared/i18n';

const CATEGORY_UI: Readonly<Record<SoundCategory, { label: string; hint: string }>> = {
  alerts: { label: tr("Alerts"), hint: tr("The bell marks a request for your input. A click marks a completed task.") },
  keys: { label: tr("Keyboard"), hint: tr("You hear keystrokes only from active desks the camera can see.") },
  elevator: { label: tr("Elevator"), hint: tr("The elevator chime marks arrivals and departures.") },
  social: { label: tr("Hangouts"), hint: tr("Play sound cues for the ping-pong table and arcade machines.") },
};

export class SoundSettingsGroup {
  readonly el: HTMLElement;
  private readonly refresh: () => void;

  constructor(ctx: UiContext, playback: SoundControl) {
    const apply = (gesture: Parameters<typeof soundEdit>[1]) => {
      const edit = soundEdit(ctx.prefs, gesture);
      if (edit.change) ctx.updatePrefs(edit.change);
      if (edit.audition) playback.preview(edit.audition);
    };
    const id = 'ui-snd-master';
    const master = preferenceSwitch(id, () => apply({ kind: 'master' }));
    const volume = h('input', { class: 'ui-snd__range', type: 'range', attrs: { min: 0, max: 100, step: 5, 'aria-label': tr("Sound volume") } });
    const output = h('span', { class: 'ui-snd__value', attrs: { 'aria-hidden': 'true' } });
    const announceVolume = () => {
      const percent = volume.value + '%';
      setText(output, percent);
      setAttr(volume, 'aria-valuetext', percent);
    };
    volume.addEventListener('input', () => {
      apply({ kind: 'volume', percent: volume.value });
      announceVolume();
    });
    volume.addEventListener('change', () => apply({ kind: 'volume-commit' }));
    const updateThumb = attachRangeMotion(volume, output);
    const chipRow = h('div', { class: 'ui-snd__chips', role: 'group', attrs: { 'aria-label': tr("Sound categories") } });
    const channels = SOUND_CATEGORIES.map(category => {
      const { label, hint } = CATEGORY_UI[category];
      const button = h('button', { class: 'ui-snd__chip', type: 'button', text: label, title: hint, attrs: { 'aria-pressed': 'true' } });
      button.addEventListener('click', () => apply({ kind: 'category', category }));
      chipRow.append(button);
      return { channel: category, control: button };
    });
    const details = h(
      'div',
      { class: 'ui-snd__details' },
      h('div', { class: 'ui-set ui-snd__vol' }, h('span', { class: 'ui-set__label', text: tr("Volume") }), volume, output),
      h('div', { class: 'ui-set ui-set--stack' }, h('span', { class: 'ui-set__label', text: tr("Play sound") }), chipRow, h('span', { class: 'ui-set__hint', text: tr("Choose which sounds you want to hear. Alerts mark requests and finishes, typing comes from visible desks, the elevator marks arrivals and departures, and games have their own cues.") })),
    );

    this.el = h(
      'div',
      { class: 'ui-set-group ui-snd' },
      h('h3', { text: tr("Sounds") }),
      h(
        'div',
        { class: 'ui-set' },
        h(
          'div',
          { class: 'ui-set__text' },
          h('span', { class: 'ui-set__label', text: tr("Office sounds"), attrs: { id } }),
          h('span', { class: 'ui-set__hint', text: tr("The browser plays these sounds quietly. When the tab is hidden, it plays only the bell for requests that need you.") }),
        ),
        master,
      ),
      details,
    );
    this.refresh = () => {
      const settings = ctx.prefs;
      const inactive = !settings.sound;
      const value = volumeDisplay(settings.sounds, volume.ownerDocument.activeElement === volume, volume.value);
      if (value !== volume.value) volume.value = value;
      announceVolume();
      updateThumb();
      setAttr(master, 'aria-checked', String(settings.sound));
      details.classList.toggle('is-off', inactive);
      for (const control of [volume, ...channels.map(entry => entry.control)]) control.disabled = inactive;
      for (const { channel, control } of channels) setAttr(control, 'aria-pressed', String(settings.sounds[channel]));
    };
  }

  render(): void {
    this.refresh();
  }
}
