// Project live attention into the tab title, optional sounds, and opted-in browser notifications.
import type { AgentInfo, Notice } from '../../../shared/types';
import type { SoundBoard } from '../audio/board';
import type { UiComponent, UiContext } from './context';
import { availableNotificationState, browserAttention, type NotificationState, type OfficeAttentionPort } from './browser-attention';
import { noticeTarget } from './notice-target';

export type { NotificationState } from './browser-attention';

export const notificationState = () => availableNotificationState(globalThis.Notification);

export function officeTabTitle(agents: readonly Pick<AgentInfo, 'status'>[]): string {
  let pending = 0;
  for (const agent of agents) if (agent.status === 'waiting') pending++;
  return pending ? `(${pending}) BitBuddies` : 'BitBuddies';
}

const noticeCues = { alert: 'chime', success: 'pop' } as const;

export function officeNoticeEffect(level: Notice['level'], optedIn: boolean, hidden: boolean, permission: NotificationState) {
  const sound = level === 'alert' || level === 'success' ? noticeCues[level] : null;
  return { sound, notification: level === 'alert' && optedIn && hidden && permission === 'granted' };
}

export class Notifier implements UiComponent {
  private assignedTitle: string | undefined;

  constructor(
    private readonly ctx: UiContext,
    private readonly sounds: Pick<SoundBoard, 'play'>,
    private readonly attention: OfficeAttentionPort = browserAttention(),
  ) {
    ctx.store.on('notice', notice => this.deliver(notice));
  }

  enableBrowserNotifications(): Promise<NotificationState> {
    return this.attention.request();
  }

  render(): void {
    const live = this.ctx.store.liveSnapshot;
    const title = officeTabTitle(live?.agents ?? []);
    if (this.assignedTitle === title) return;
    this.attention.setTitle(title);
    this.assignedTitle = title;
  }

  private deliver(notice: Notice): void {
    const effect = officeNoticeEffect(notice.level, this.ctx.prefs.browserNotifications,
      this.attention.pageHidden(), this.attention.permission());
    if (effect.sound) this.sounds.play(effect.sound);
    if (!effect.notification) return;
    this.attention.publishNotice(notice, () => {
      const selection = noticeTarget(this.ctx, notice, false);
      if (selection) this.ctx.select(selection, { focus: true });
    });
  }
}
