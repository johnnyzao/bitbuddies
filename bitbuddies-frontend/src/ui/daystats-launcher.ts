// Top bar "My day" button. The panel (ui/daystats.ts , with graphics and shared accumulator) is in one
// separate piece of the bundle and is only downloaded at first opening; in the ?mock= 1 already loads at the beginning, for the
// local accumulator counting since the page opened.
import type { UiComponent, UiContext } from './context';
import type { DayPanel } from './daystats';
import { iconButton } from './dom';
import { MY_DAY_ICON } from './office-menu-art';
import { tr } from '../../../shared/i18n';

export class DayLauncher implements UiComponent {
  readonly button: HTMLButtonElement;
  private panel: DayPanel | null = null;
  private loading: Promise<DayPanel> | null = null;

  /** `mount` puts the panel window in the interface when it is created. */
  constructor(
    private readonly ctx: UiContext,
    private readonly mount: (el: HTMLElement) => void,
  ) {
    this.button = iconButton(MY_DAY_ICON, tr("Open the office journal (M)"), () => this.toggle());
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-controls', 'ui-day');
    this.button.setAttribute('aria-expanded', 'false');
    if (ctx.store.mock) void this.load();
  }

  toggle(): void {
    if (this.panel) this.panel.toggle();
    else
      void this.load()
        .then((p) => p.open())
        .catch(() => this.ctx.announce(tr("Couldn't open the My day panel.")));
  }

  render(): void {
    this.panel?.render();
  }

  private load(): Promise<DayPanel> {
    if (this.loading) return this.loading;
    const pending = this.mountPanel();
    this.loading = pending;
    void pending.catch(() => {
      if (this.loading === pending) this.loading = null;
    });
    return pending;
  }

  private async mountPanel(): Promise<DayPanel> {
    const { DayPanel } = await import('./daystats');
    const panel = new DayPanel(this.ctx, this.button);
    this.mount(panel.el);
    return this.panel = panel;
  }
}
