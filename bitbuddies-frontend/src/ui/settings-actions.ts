import { LOCALE_STORAGE_KEY, normalizeLocale, type Locale } from '../../../shared/i18n';
import type { NotificationState } from './notify';

type LanguageStorage = Pick<Storage, 'setItem' | 'removeItem'>;

export function writeLanguagePreference(raw: string, before: Locale | undefined, storage: () => LanguageStorage): 'unchanged' | 'stored' | 'denied' {
  const next = normalizeLocale(raw);
  if (next === before) return 'unchanged';
  try {
    const saved = storage();
    if (next === undefined) saved.removeItem(LOCALE_STORAGE_KEY);
    else saved.setItem(LOCALE_STORAGE_KEY, next);
    return 'stored';
  } catch {
    return 'denied';
  }
}

interface SettingsPort {
  demoAllowed(): boolean;
  demoActive(): boolean;
  putDemo(enabled: boolean): Promise<boolean>;
  notificationsOn(): boolean;
  requestNotifications(): Promise<NotificationState>;
  setNotifications(on: boolean): void;
  remote(): boolean;
  signOut(): Promise<boolean>;
  refresh(): void;
}

export class SettingsActions {
  private readonly working = new Set<'demo' | 'notifications' | 'logout'>();

  constructor(private readonly io: SettingsPort) {}

  get demoPending(): boolean { return this.working.has('demo'); }
  get notificationPending(): boolean { return this.working.has('notifications'); }
  get logoutPending(): boolean { return this.working.has('logout'); }

  async toggleDemo(): Promise<'enabled' | 'disabled' | 'rejected' | 'offline' | undefined> {
    if (!this.io.demoAllowed() || this.demoPending) return;
    const enabled = !this.io.demoActive();
    this.begin('demo');
    try {
      if (!(await this.io.putDemo(enabled))) return 'rejected';
      return enabled ? 'enabled' : 'disabled';
    } catch { return 'offline'; }
    finally { this.end('demo'); }
  }

  async toggleNotifications(): Promise<NotificationState | undefined> {
    if (this.notificationPending) return;
    if (this.io.notificationsOn()) {
      this.io.setNotifications(false);
      return;
    }
    this.begin('notifications');
    try {
      const state = await this.io.requestNotifications();
      this.io.setNotifications(state === 'granted');
      return state;
    } finally { this.end('notifications'); }
  }

  async logout(): Promise<boolean | undefined> {
    if (!this.io.remote() || this.logoutPending) return;
    this.begin('logout');
    try {
      if (await this.io.signOut()) return true; // Keep disabled until the redirect finishes.
    } catch { /* Treat a failed redirect as a failed operation. */ }
    this.end('logout');
    return false;
  }

  private begin(kind: 'demo' | 'notifications' | 'logout'): void {
    this.working.add(kind);
    this.io.refresh();
  }

  private end(kind: 'demo' | 'notifications' | 'logout'): void {
    this.working.delete(kind);
    this.io.refresh();
  }
}
