import type { UiContext } from './context';
import { HoverTip } from './hovertip';
import { ConnectionBanner, EmptyState, Splash } from './overlays';
import { Toasts } from './toasts';
import { UpdateBanner } from './update';

export function officeAmbientUi(ctx: UiContext, demoHref: () => string) {
  const notices = new Toasts(ctx);
  const reconnect = new ConnectionBanner(ctx);
  const release = new UpdateBanner(ctx.store);
  const vacant = new EmptyState(ctx, demoHref);
  const tooltip = new HoverTip(ctx);
  const startup = new Splash(ctx);
  return {
    elements: [notices.el, reconnect.el, release.el, vacant.el, tooltip.el],
    startup,
    notices,
    repaint: [vacant, reconnect, tooltip],
  };
}
