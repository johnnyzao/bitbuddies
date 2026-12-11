import type { UiComponent, UiContext } from './context';
import { h, setAttr, setHidden, setText, setTitle } from './dom';
import { ICONS } from './icons';
import { versionChipTitle, versionInfo } from './release-state';
import { mountAboutReleaseView, ReleaseProbe } from './about-release-view';
import { tr } from '../../../shared/i18n';

export { safeGithubUrl, UPDATE_SEEN_KEY, updateStatusLine, versionChipTitle, versionInfo, type UpdateTone } from './release-state';

export function attachVersionChip(ctx: UiContext): UiComponent & { el: HTMLButtonElement } {
  const caption = h('span', { class: 'ui-version__text' });
  const arrow = h('span', { class: 'ui-version__icon', attrs: { 'aria-hidden': 'true' } });
  arrow.innerHTML = ICONS.arrowDown;
  const el = h('button', { class: 'ui-version', type: 'button', hidden: true, on: { click: () => ctx.openAbout() } },
    arrow, caption);
  function describe(button: HTMLElement, label: string): void {
    setTitle(button, label);
    setAttr(button, 'aria-label', label || null);
  }
  return {
    el,
    render() {
      const reading = versionInfo(ctx.store.liveSnapshot);
      setHidden(el, !reading);
      setText(caption, reading ? 'v' + reading.version : '');
      describe(el, reading ? versionChipTitle(reading.version, reading.updates, ctx.now()) : '');
    },
  };
}

export class AboutGroup {
  private readonly probe = new ReleaseProbe(() => this.ctx.store.checkUpdates(), () => this.render());
  private readonly card = mountAboutReleaseView(() => { void this.check(); });
  readonly el = this.card.element;

  constructor(private readonly ctx: UiContext) {}

  render(): void {
    const { store } = this.ctx;
    const reading = versionInfo(store.liveSnapshot);
    this.card.show(reading ? this.probe.read(reading, store.connection === 'open', this.ctx.now()) : null);
  }

  /** Roll to the section and highlight it for an instant (click on the version number). */
  highlight(): void {
    const section = this.el;
    section.scrollIntoView({ block: 'nearest' });
    const pulse = 'is-highlight';
    if (section.classList.contains(pulse)) {
      section.classList.toggle(pulse, false);
      section.getBoundingClientRect();
    }
    section.classList.toggle(pulse, true);
  }

  private async check(): Promise<void> {
    const { store } = this.ctx;
    if (await this.probe.check(versionInfo(store.liveSnapshot), store.connection === 'open')) this.ctx.invalidate();
  }
}
