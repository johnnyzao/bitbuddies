import { tr } from '../../../shared/i18n';
import type { Notice } from '../../../shared/types';

export type NotificationState = NotificationPermission | 'unsupported';
type NotificationApi = Pick<typeof Notification, 'permission' | 'requestPermission'> &
  (new (title: string, options: NotificationOptions) => Pick<Notification, 'onclick' | 'close'>);

export interface OfficeAttentionPort {
  permission(): NotificationState;
  request(): Promise<NotificationState>;
  pageHidden(): boolean;
  setTitle(title: string): void;
  publishNotice(notice: Pick<Notice, 'text' | 'agentId' | 'id'>, select: () => void): void;
}

export const availableNotificationState = (api?: Pick<NotificationApi, 'permission'>): NotificationState =>
  api?.permission ?? 'unsupported';

export function browserAttention(
  browser: () => NotificationApi | undefined = () => globalThis.Notification,
  page: () => Pick<Document, 'hidden' | 'title'> = () => document,
  focusWindow: () => void = () => window.focus(),
): OfficeAttentionPort {
  const permission = () => availableNotificationState(browser());
  return {
    permission,
    async request() {
      const current = browser();
      if (current?.permission !== 'default') return availableNotificationState(current);
      try {
        return await current.requestPermission();
      } catch {
        return permission();
      }
    },
    pageHidden: () => page().hidden,
    setTitle: title => { page().title = title; },
    publishNotice(notice, select) {
      const api = browser();
      if (!api) return;
      try {
        const surface = new api(tr("BitBuddies · Input needed"), {
          body: notice.text,
          tag: notice.agentId ?? notice.id,
          icon: import.meta.env.BASE_URL + 'assets/brand/bitbuddies/icon-32.png',
        });
        surface.onclick = () => {
          try {
            focusWindow();
            select();
          } finally {
            surface.close();
          }
        };
      } catch {
        // The in-office toast remains available where direct browser delivery is unavailable.
      }
    },
  };
}
