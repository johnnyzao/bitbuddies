import { describe, expect, it, vi } from 'vitest';
import { LOCALE_STORAGE_KEY } from '../../../shared/i18n';
import type { NotificationState } from './notify';
import { SettingsActions, writeLanguagePreference } from './settings-actions';

const port = {
  demoAllowed: () => true, demoActive: () => false, putDemo: async () => true,
  notificationsOn: () => false, requestNotifications: async () => 'granted' as NotificationState, setNotifications() {},
  remote: () => false, signOut: async () => false, refresh() {},
};

describe('settings commands', () => {
  it('only changes demo mode on the permitted view and submits no duplicate while awaiting an answer', async () => {
    let active = true;
    let respond!: (ok: boolean) => void;
    const putDemo = vi.fn(() => new Promise<boolean>(resolve => { respond = resolve; }));
    const settings = new SettingsActions({ ...port, demoAllowed: () => active, demoActive: () => true, putDemo });
    const result = settings.toggleDemo();
    expect(settings.demoPending).toBe(true);
    expect(await settings.toggleDemo()).toBeUndefined();
    respond(true);
    expect(await result).toBe('disabled');
    expect(putDemo.mock.calls).toEqual([[false]]);
    active = false;
    expect(await settings.toggleDemo()).toBeUndefined();
    expect(putDemo).toHaveBeenCalledOnce();
  });

  it('writes browser consent only after the outcome and does not sign out a local browser', async () => {
    const setNotifications = vi.fn();
    const signOut = vi.fn(async () => true);
    const settings = new SettingsActions({ ...port, requestNotifications: async () => 'denied', setNotifications, signOut });
    expect(await settings.toggleNotifications()).toBe('denied');
    expect(setNotifications).toHaveBeenCalledWith(false);
    expect(await settings.logout()).toBeUndefined();
    expect(signOut).not.toHaveBeenCalled();
    const remote = new SettingsActions({ ...port, remote: () => true, signOut });
    expect(await remote.logout()).toBe(true);
    expect(remote.logoutPending).toBe(true);
    expect(await remote.logout()).toBeUndefined();
  });

  it('only reloads after a changed locale preference was saved or removed', () => {
    const data = { removeItem: vi.fn(), setItem: vi.fn() };
    const storage = () => data;
    expect(writeLanguagePreference('pt-BR', 'pt-PT', storage)).toBe('unchanged');
    expect(data.setItem).not.toHaveBeenCalled();
    expect(writeLanguagePreference('es', undefined, storage)).toBe('stored');
    expect(data.setItem).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, 'es');
    expect(writeLanguagePreference('auto', 'es', storage)).toBe('stored');
    expect(data.removeItem).toHaveBeenCalledWith(LOCALE_STORAGE_KEY);
    expect(writeLanguagePreference('es', 'fr', () => { throw Error('denied'); })).toBe('denied');
  });
});
