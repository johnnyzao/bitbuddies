import type { UiContext } from './context';
import { HoverTip } from './hovertip';
import { ConnectionBanner, EmptyState, Splash } from './overlays';
import { Toasts } from './toasts';
import { UpdateBanner } from './update';
import { UpdateToaster } from './version';

export function officeAmbientUi(ctx: UiContext, demoHref: () => string, mini: { pinned: boolean; toggle(): void }) {
  const notices = new Toasts(ctx, mini);
  const releaseNotice = new UpdateToaster(ctx, notice => notices.push(notice));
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
    releaseNotice,
  };
}
