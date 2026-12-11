// Settings window: office options, warnings, demo mode and version information.
import { access, ownerAccess, remoteLogout } from '../net/access';
import { attachScrollbar, ChoiceMenu } from './component-motion';
import type { OfficeViewContext, UiComponent, UiContext } from './context';
import { h, iconButton, setHidden } from './dom';
import { ICONS } from './icons';
import { notificationState, type Notifier } from './notify';
import { PopupShell } from './popup-shell';
import { MAX_WORK_TRANSFER_TOKENS, workTransferTokens } from './prefs';
import { mountSettingsFields } from './settings-fields';
import { SettingsActions, writeLanguagePreference } from './settings-actions';
import { OwnerAccessSettings } from './settings-owner-access';
import { SoundSettingsGroup } from './settings-sound';
import { TeamSettingsDialog } from './team-settings';
import type { SoundControl } from './sound';
import { AboutGroup } from './version';
import { getLocale, getLocalePreference, LOCALES, tr } from '../../../shared/i18n';

/** Saves the choice and reloads the interface in the selected language. */
function pickLanguage(value: string, menu: ChoiceMenu): void {
  const previous = getLocalePreference();
  const result = writeLanguagePreference(value, previous, () => localStorage);
  if (result === 'denied') menu.setValue(previous ?? 'auto');
  else if (result === 'stored') location.reload();
}

export class SettingsDialog implements UiComponent {
  readonly el: HTMLDialogElement;
  private readonly shell: PopupShell;
  private readonly fields: ReturnType<typeof mountSettingsFields>;
  private soundGroup?: SoundSettingsGroup;
  private demoGroup: HTMLElement;
  /** Only on the mobile page (remote door with login): leave this device. */
  private remoteGroup: HTMLElement;
  private logoutBtn: HTMLButtonElement;
  private about?: AboutGroup;
  private readonly actions: SettingsActions;
  private readonly teamEntry?: HTMLElement;
  private readonly ownerAccessSettings?: OwnerAccessSettings;
  private readonly transferLimit = h('input', { class: 'ui-rename__input', type: 'number', attrs: {
    id: 'ui-work-transfer-tokens', min: '1', max: String(MAX_WORK_TRANSFER_TOKENS), step: '1',
  } });
  private anchor: HTMLElement | null = null;

  constructor(
    private ctx: OfficeViewContext,
    private owner?: { ctx: UiContext; notifier: Notifier; sound: SoundControl },
  ) {
    this.actions = new SettingsActions({
      demoAllowed: () => !!owner && !ctx.store.mock && (!access().remote || access().owner === true),
      demoActive: () => !!owner?.ctx.store.liveSnapshot?.meta.demo,
      putDemo: async on => await owner?.ctx.store.setDemo(on) ?? false,
      notificationsOn: () => ctx.prefs.browserNotifications,
      requestNotifications: async () => await owner?.notifier.enableBrowserNotifications() ?? 'unsupported',
      setNotifications: browserNotifications => ctx.updatePrefs({ browserNotifications }),
      remote: () => !!owner && access().remote,
      signOut: () => remoteLogout(),
      refresh: () => ctx.invalidate(),
    });
    this.fields = mountSettingsFields({
      read: () => ctx.prefs,
      change: patch => ctx.updatePrefs(patch),
    }, {
      demo: () => void this.toggleDemo(),
      notifications: () => void this.toggleNotifications(),
    }, ctx.signal);
    this.soundGroup = owner ? new SoundSettingsGroup(owner.ctx, owner.sound) : undefined;
    if (owner && !ctx.store.mock) {
      if (!access().remote) this.ownerAccessSettings = new OwnerAccessSettings();
      const team = new TeamSettingsDialog(ctx.root, ctx.signal);
      const openTeam = h('button', { type: 'button', class: 'ui-btn', text: tr('Open team'),
        attrs: { 'aria-haspopup': 'dialog', 'aria-controls': team.el.id }, on: { click: () => team.open(openTeam) } });
      this.teamEntry = h('div', { class: 'ui-set-group' }, h('h3', { text: tr('My team') }),
        h('div', { class: 'ui-set' },
          h('p', { class: 'ui-set__hint', text: tr('Personal roles, models and delegation for new sessions.') }), openTeam));
    }

    const languagePreference = getLocalePreference();
    const language = new ChoiceMenu(
      'ui-language-menu',
      tr("Language"),
      [
        { value: 'auto', label: tr("Browser language") },
        ...LOCALES.map(({ id, name }) => ({ value: id, label: name })),
      ],
      (value) => pickLanguage(value, language),
    );
    language.trigger.id = 'ui-language';
    if (!languagePreference) language.trigger.setAttribute('aria-describedby', 'ui-language-hint');
    language.setValue(languagePreference ?? 'auto');
    const languageName = LOCALES.find(({ id }) => id === getLocale())?.name ?? getLocale();
    const languageGroup = h(
      'div',
      { class: 'ui-set-group' },
      h('h3', {}, h('label', { text: tr("Language"), attrs: { for: language.trigger.id } })),
      h(
        'div',
        { class: 'ui-set ui-set--stack' },
        language.el,
        languagePreference ? null : h('span', {
          class: 'ui-set__hint',
          text: tr("Current language: {0}", [languageName]),
          attrs: { id: 'ui-language-hint' },
        }),
      ),
    );

    this.demoGroup = h(
      'div',
      { class: 'ui-set-group' },
      h('h3', { text: tr("Data") }),
      this.fields.demo,
      h('a', { class: 'ui-link-btn', text: tr("Open interactive demo"), attrs: { href: '?mock=1', target: '_blank', rel: 'noopener' } }),
    );

    this.logoutBtn = h('button', { class: 'ui-btn', type: 'button', text: tr("Sign out"), on: { click: () => void this.logout() } }) as HTMLButtonElement;
    this.remoteGroup = h(
      'div',
      { class: 'ui-set-group', hidden: true },
      h('h3', { text: tr("Phone access") }),
      h(
        'div',
        { class: 'ui-set' },
        h(
          'div',
          { class: 'ui-set__text' },
          h('span', { class: 'ui-set__label', text: tr("Sign out of this device") }),
          h('span', { class: 'ui-set__hint', text: tr("Signing out revokes this login, including copies of its session cookie. Sign in again to return.") }),
        ),
        this.logoutBtn,
      ),
    );

    this.about = owner ? new AboutGroup(owner.ctx) : undefined;
    this.transferLimit.addEventListener('change', () => {
      const value = workTransferTokens(this.transferLimit.valueAsNumber);
      if (value !== undefined) ctx.updatePrefs({ workTransferTokens: value });
      else this.transferLimit.value = String(ctx.prefs.workTransferTokens);
    });

    const close = iconButton(ICONS.close, tr("Close settings"), () => this.hide(), 'ui-icon-btn--sm');
    const body = h(
      'div',
      { class: 'ui-settings__body', attrs: { id: 'ui-settings-body' } },
      h('div', { class: 'ui-set-group' }, h('h3', { text: tr("Appearance") }), this.fields.theme),
      h(
        'div',
        { class: 'ui-set-group' },
        h('h3', { text: tr("Office") }),
        ...this.fields.office,
      ),
      owner ? h('div', { class: 'ui-set-group' }, h('h3', { text: tr("Alerts") }), this.fields.alerts) : null,
      owner ? h('div', { class: 'ui-set-group' }, h('h3', { text: tr('Chat center') }), this.fields.suggestions) : null,
      this.teamEntry,
      this.ownerAccessSettings?.el,
      owner ? h('div', { class: 'ui-set-group' }, h('h3', { text: tr('Pass work') }),
        h('div', { class: 'ui-set' }, h('div', { class: 'ui-set__text' },
          h('label', { class: 'ui-set__label', attrs: { for: this.transferLimit.id }, text: tr('Token threshold per session') }),
          h('span', { class: 'ui-set__hint', text: tr('Agents suggest passing work when they reach this many accumulated tokens.') })), this.transferLimit)) : null,
      this.soundGroup?.el,
      owner ? languageGroup : null,
      owner ? this.demoGroup : null,
      owner ? this.remoteGroup : null,
      this.about?.el,
    );
    const scroll = attachScrollbar(body, tr("Settings"), ctx.signal);
    this.el = h(
      'dialog',
      { class: 'ui-dialog ui-settings', attrs: { 'aria-labelledby': 'ui-settings-title', id: 'ui-settings' } },
      h('div', { class: 'ui-dialog__head' }, h('h2', { text: tr("Settings"), attrs: { id: 'ui-settings-title' } }), close),
      scroll.el,
    );
    this.shell = new PopupShell(this.el, () => this.hide());
    ctx.signal?.addEventListener('abort', () => this.hide(true), { once: true });
    this.el.addEventListener('close', () => {
      language.close(false, true);
      if (!this.isOpen) this.anchor?.setAttribute('aria-expanded', 'false');
    });
  }

  get isOpen(): boolean {
    return this.el.open;
  }

  toggle(anchor: HTMLElement): void {
    if (this.isOpen) return this.hide();
    this.anchor = anchor;
    this.shell.show();
    anchor.setAttribute('aria-expanded', 'true');
    this.render();
    void this.ownerAccessSettings?.refresh();
  }

  /** Opens (if closed) and leads to the "About" section. */
  showAbout(anchor: HTMLElement): void {
    if (!this.isOpen) this.toggle(anchor);
    this.render();
    requestAnimationFrame(() => this.about?.highlight());
  }

  hide(immediate = false): void {
    this.shell.close(immediate);
  }

  private async logout(): Promise<void> {
    if (await this.actions.logout() === false) this.ctx.announce(tr("The server didn't confirm sign-out. Try again."));
  }

  render(): void {
    const remote = access().remote;
    if (this.teamEntry) setHidden(this.teamEntry, !ownerAccess());
    this.fields.render({
      demo: Boolean(this.owner?.ctx.store.liveSnapshot?.meta.demo),
      demoPending: this.actions.demoPending,
      notifications: notificationState(),
      notificationPending: this.actions.notificationPending,
    });
    this.soundGroup?.render();
    if (this.transferLimit !== document.activeElement) this.transferLimit.value = String(this.ctx.prefs.workTransferTokens);
    setHidden(this.demoGroup, this.ctx.store.mock || remote);
    setHidden(this.remoteGroup, !remote);
    this.logoutBtn.disabled = this.actions.logoutPending;
    this.about?.render();
  }

  private async toggleNotifications(): Promise<void> {
    if (await this.actions.toggleNotifications() === 'denied') this.ctx.announce(tr("Notifications blocked by the browser."));
  }

  private async toggleDemo(): Promise<void> {
    const result = await this.actions.toggleDemo();
    if (result === 'enabled') this.ctx.announce(tr("Demo mode on."));
    else if (result === 'disabled') this.ctx.announce(tr("Demo mode off."));
    else if (result === 'rejected') this.ctx.announce(tr("Couldn't change demo mode."));
    else if (result === 'offline') this.ctx.announce(tr("Couldn't reach the server."));
  }
}
