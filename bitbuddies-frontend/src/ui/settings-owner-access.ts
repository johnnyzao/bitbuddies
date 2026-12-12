import { tr } from '../../../shared/i18n';
import { h } from './dom';

export function privateOfficeAddress(state: RemoteStatus): string | undefined {
  if (!state.configured || !state.enabled || !state.linked || !state.url) return;
  try {
    const url = new URL(state.url);
    if (url.protocol === 'https:' && url.origin === state.url) return url.origin + '/';
  } catch { /* Wait for the host to provide a usable origin. */ }
}

type RemoteStatus = { configured: boolean; linked: boolean; enabled: boolean; url?: string };
const endpoint = '/api/host/remote-access';

export class OwnerAccessSettings {
  private readonly status = h('p', { class: 'ui-set__hint', attrs: { role: 'status' } });
  private readonly linkAccount = h('a', { class: 'ui-link-btn', hidden: true, text: tr('Connect Circuit account'),
    attrs: { href: '/circuit/login/?view=app&intent=owner' } });
  private readonly address = h('a', { class: 'ui-link-btn', hidden: true, text: tr('Open remote office'),
    attrs: { target: '_blank', rel: 'noopener noreferrer' } });
  private readonly copy = h('button', { type: 'button', class: 'ui-btn', hidden: true,
    text: tr('Copy private office link'), on: { click: () => void this.copyAddress() } });
  private readonly hint = h('p', { class: 'ui-set__hint', hidden: true,
    text: tr('Keep this computer on. On the other device, sign in with the same account and check the project and session before replying.') });
  private readonly toggle = h('button', { type: 'button', class: 'ui-btn', hidden: true,
    on: { click: () => void this.update(!this.enabled) } }) as HTMLButtonElement;
  readonly el = h('section', { class: 'ui-set-group', attrs: { 'aria-labelledby': 'ui-owner-access-title' }, hidden: true },
    h('h3', { text: tr('Remote access'), attrs: { id: 'ui-owner-access-title' } }),
    h('div', { class: 'ui-set ui-set--stack' },
      h('p', { class: 'ui-set__hint', text: tr('Open your private office from another computer with the same Circuit account. Street invitations do not give access.') }),
      this.status, this.linkAccount, this.address, this.copy, this.hint, this.toggle));

  private enabled = false;
  private pending = false;
  private reconnectTimer?: ReturnType<typeof setTimeout>;

  async refresh(): Promise<void> {
    if (this.pending) return;
    try { await this.update(); } catch { /* The panel is unavailable on an older backend. */ }
  }

  private clearAddress(): void {
    this.address.removeAttribute('href');
    this.address.removeAttribute('title');
    this.address.hidden = this.copy.hidden = this.hint.hidden = true;
  }

  private async copyAddress(): Promise<void> {
    const url = this.address.getAttribute('href');
    if (!url || this.pending || !this.enabled) return;
    try {
      await navigator.clipboard.writeText(url);
      if (this.address.getAttribute('href') === url) this.status.textContent = tr('Private link copied. Only share it with your own devices.');
    } catch {
      if (this.address.getAttribute('href') === url) this.status.textContent = tr('Copy the address from the remote office link.');
    }
  }

  private async update(enabled?: boolean): Promise<void> {
    if (this.pending) return;
    this.pending = true;
    if (enabled !== undefined) this.clearAddress();
    this.toggle.disabled = true;
    try {
      const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(35_000),
        ...(enabled === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }) }) });
      const state = await response.json() as RemoteStatus & { error?: string };
      if (!response.ok) {
        if (state.error === 'remote_unlinked') {
          this.clearAddress();
          this.linkAccount.hidden = false;
          this.status.textContent = tr('Connect your Circuit account here first.');
          return;
        }
        throw new Error('Remote access state unavailable');
      }
      this.render(state);
    } catch {
      this.clearAddress();
      if (!this.el.hidden || enabled !== undefined) this.status.textContent = tr("Couldn't update remote access. Try again.");
    } finally {
      this.pending = false;
      this.toggle.disabled = false;
    }
  }

  private render(state: RemoteStatus): void {
    clearTimeout(this.reconnectTimer);
    this.clearAddress();
    if (!state.configured) { this.el.hidden = true; return; }
    this.el.hidden = false;
    this.enabled = state.enabled;
    this.linkAccount.hidden = state.linked;
    this.toggle.hidden = !state.linked && !state.enabled;
    this.toggle.textContent = state.enabled ? tr('Disable remote access') : tr('Enable remote access');
    this.status.textContent = state.enabled ? tr('Remote access is on. Turning it off signs out all remote browsers and closes their previews.')
      : state.linked ? tr('Remote access is off.') : tr('Connect your Circuit account here first.');
    const address = privateOfficeAddress(state);
    if (state.enabled && state.linked && !address) {
      this.status.textContent = tr('Waiting for the remote address…');
      this.reconnectTimer = setTimeout(() => {
        if (this.el.getClientRects().length) void this.refresh();
      }, 1800);
    }
    if (address) {
      this.address.setAttribute('href', address);
      this.address.title = address;
      this.address.hidden = this.copy.hidden = this.hint.hidden = false;
    }
  }
}
