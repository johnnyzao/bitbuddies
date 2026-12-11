import { tr } from '../../../shared/i18n';
import { parseAppearanceParts } from '../../../shared/appearance';
import { DOT_AVATAR_EDGE, normalizeDotAvatar, readDotAvatarPixels } from '../art/dot-avatar-pixels';
import { bitbuddiesAppearance } from '../art/character/cast';
import { SALAZAR_PARTS } from '../art/character/office-salazar';
import { serializeWireAppearance } from '../art/character/circuit-player';
import { officeCharacterSprite } from '../art/office-portraits';
import { dotBody, readDotAppearance, type DotAppearance } from '../net/office-dot';
import { h, iconButton } from './dom';
import { ICONS } from './icons';
import { PopupShell } from './popup-shell';
import { WardrobeModal } from './wardrobe-modal';
import './dot-appearance-dialog.css';

const PNG = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const LIMIT = 8 * 1024 * 1024;

async function openCapture(file: Blob): Promise<ImageBitmap> {
  if (file.type !== 'image/png' || file.size > LIMIT || file.size < 33) throw new Error('Unsupported image');
  const header = await file.slice(0, 24).arrayBuffer();
  const bytes = new Uint8Array(header);
  const view = new DataView(header);
  const w = view.getUint32(16), h = view.getUint32(20);
  if (!PNG.every((byte, i) => byte === bytes[i]) || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 ||
      !w || !h || w > 4096 || h > 4096 || w * h > 8_388_608) throw new Error('Invalid PNG dimensions');
  return createImageBitmap(file);
}

export class DotAppearanceDialog {
  readonly el: HTMLDialogElement;
  private readonly shell: PopupShell;
  private readonly status = h('p', { class: 'ui-set__hint', attrs: { role: 'status' } });
  private readonly sprite = h('canvas', { class: 'ui-dot-settings__sprite', attrs: { width: '96', height: '136', role: 'img', 'aria-label': tr('Dot appearance preview') } });
  private readonly file = h('input', { type: 'file', attrs: { accept: 'image/png', 'aria-label': tr('Dot avatar PNG') } });
  private readonly neutral = h('button', { type: 'button', class: 'ui-btn', text: tr('Neutral appearance'), on: { click: () => this.choose({ kind: 'neutral' }) } });
  private readonly salazar = h('button', { type: 'button', class: 'ui-btn', text: 'Salazar', on: { click: () => this.choose({ kind: 'salazar' }) } });
  private readonly dress = h('button', { type: 'button', class: 'ui-btn', text: tr('Personalize in the Wardrobe'),
    attrs: { 'aria-haspopup': 'dialog' }, on: { click: () => this.openWardrobe() } });
  private readonly save = h('button', { type: 'button', class: 'ui-btn', text: tr('Save'), on: { click: () => void this.persist() } });
  private readonly crop: HTMLElement;
  private readonly pairName = h('input', { type: 'text', class: 'ui-rename__input', attrs: { maxlength: '40', autocomplete: 'off' } });
  private readonly pairCode = h('code', { class: 'ui-dot-settings__code', hidden: true });
  private readonly pair = h('button', { type: 'button', class: 'ui-btn', text: tr('Get pairing code'), on: { click: () => void this.startPairing() } });
  private readonly plugin = h('a', { class: 'ui-link-btn', text: tr('Open the BitBuddies plugin in ChatGPT'), hidden: true,
    attrs: { target: '_blank', rel: 'noopener noreferrer' } });
  private readonly promptCopy = h('button', { type: 'button', class: 'ui-btn', text: tr('Copy pairing instructions'), hidden: true,
    on: { click: () => void this.copyPairing() } });
  private readonly approve = h('button', { type: 'button', class: 'ui-btn', text: tr('Confirm this office and share its projects'), hidden: true,
    on: { click: () => void this.confirmPairing() } });
  private readonly disconnect = h('button', { type: 'button', class: 'ui-btn', text: tr('Disconnect the Dot'), hidden: true,
    on: { click: () => void this.unlink() } });
  private readonly pairingGroup: HTMLElement;
  private readonly pairHint = h('p', { class: 'ui-set__hint', attrs: { role: 'status' } });
  private readonly zoom = this.slider(1, 4, .05, 1);
  private readonly panX = this.slider(-1, 1, .05, 0);
  private readonly panY = this.slider(-1, 1, .05, 0);
  private bitmap?: ImageBitmap;
  private candidate?: DotAppearance;
  private binding?: string;
  private nonce = 0;
  private saving = false;
  private pairTimer?: ReturnType<typeof setTimeout>;
  private fingerprint?: string;
  private wardrobe?: WardrobeModal;

  constructor() {
    this.crop = h('div', { class: 'ui-dot-settings__crop', hidden: true },
      h('label', {}, tr('Crop zoom'), this.zoom), h('label', {}, tr('Crop horizontally'), this.panX),
      h('label', {}, tr('Crop vertically'), this.panY));
    const close = iconButton(ICONS.close, tr('Close'), () => this.shell.close());
    this.pairingGroup = h('section', { class: 'ui-dot-settings__pair', hidden: true },
      h('h3', { text: tr('Connect your Dot') }), this.plugin, h('label', {}, tr('Dot name'), this.pairName), this.pair,
      this.pairCode, this.promptCopy, this.pairHint, this.approve);
    this.el = h('dialog', { class: 'ui-dialog ui-dot-settings', attrs: { id: 'dot-settings', 'aria-labelledby': 'dot-settings-title' } },
      h('header', { class: 'ui-dialog__head' }, h('h2', { text: tr('My Dot'), attrs: { id: 'dot-settings-title' } }), close),
      this.pairingGroup,
      h('div', { class: 'ui-dot-settings__body' }, h('div', { class: 'ui-dot-settings__portrait' }, this.sprite),
        h('div', { class: 'ui-dot-settings__editor' }, h('h3', { text: tr('Appearance') }),
          h('div', { class: 'ui-dot-settings__choices' }, this.neutral, this.salazar, this.dress),
          h('label', { class: 'ui-dot-settings__import' }, tr('Use my Dot’s appearance'), this.file),
          h('p', { class: 'ui-set__hint', text: tr('Paste or choose a PNG showing only your Dot. Only the pixel art is kept.') }),
          this.crop, this.save, this.status, this.disconnect)));
    this.shell = new PopupShell(this.el, () => this.shell.close());
    this.el.addEventListener('close', () => { this.nonce++; this.dropBitmap(); this.stopPairing(); });
    this.file.addEventListener('change', () => { if (this.file.files?.[0]) void this.import(this.file.files[0]); this.file.value = ''; });
    this.el.addEventListener('paste', event => {
      if (!this.binding || !event.clipboardData) return;
      const file = [...event.clipboardData.files].find(item => item.type === 'image/png');
      if (file) { event.preventDefault(); void this.import(file); }
    });
  }

  private slider(min: number, max: number, step: number, value: number) {
    return h('input', { type: 'range', attrs: { min: String(min), max: String(max), step: String(step), value: String(value) },
      on: { input: () => this.cropCapture() } });
  }

  open(): void { this.shell.show(); void this.refresh(); }

  private openWardrobe(): void {
    if (!this.binding || this.saving) return;
    if (!this.wardrobe) {
      this.wardrobe = new WardrobeModal(undefined, {
        id: 'dot-wardrobe', title: tr('Dot Wardrobe'),
        read: () => bitbuddiesAppearance(13, dotBody(this.candidate) ?? { look: 'm' }),
        avatar: () => this.candidate?.kind === 'imported' ? readDotAvatarPixels(this.candidate.pixels) : undefined,
        apply: next => {
          const { look, ...wire } = serializeWireAppearance(next);
          const parts = parseAppearanceParts(wire);
          if (!parts || (look !== 'm' && look !== 'f')) return;
          const body = { look, parts } as const;
          this.choose(this.candidate?.kind === 'imported' ? { ...this.candidate, body } : { kind: 'custom', body });
          this.status.textContent = tr('Review the pixel art before saving.');
        },
      });
      this.el.after(this.wardrobe.el);
    }
    this.wardrobe.show();
  }

  private async refresh(): Promise<void> {
    const nonce = ++this.nonce;
    this.binding = undefined;
    this.stopPairing();
    this.pairingGroup.hidden = this.disconnect.hidden = true;
    this.plugin.hidden = true;
    this.plugin.removeAttribute('href');
    this.dropBitmap();
    this.choose(undefined);
    this.status.textContent = tr('Checking the Dot connection…');
    try {
      const response = await fetch('/api/dot', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw new Error();
      const json = await response.json();
      if (nonce !== this.nonce) return;
      if (json.linked !== true || typeof json.appearanceBinding !== 'string') {
        this.pairingGroup.hidden = json.pairingAvailable !== true;
        if (typeof json.pluginUrl === 'string') {
          const url = new URL(json.pluginUrl);
          if (url.origin === 'https://chatgpt.com' && !url.username && !url.password) {
            this.plugin.href = url.href;
            this.plugin.hidden = false;
          }
        }
        this.status.textContent = this.pairingGroup.hidden
          ? tr('Guided pairing is not configured in this installation.') : tr('Connect your Dot to customize its appearance.');
        return;
      }
      this.binding = json.appearanceBinding;
      this.disconnect.hidden = false;
      this.choose(readDotAppearance(json.appearance) ?? { kind: 'neutral' });
      this.status.textContent = '';
    } catch { if (nonce === this.nonce) this.status.textContent = tr('Could not read the Dot connection.'); }
  }

  private stopPairing(): void {
    clearTimeout(this.pairTimer);
    this.pairCode.textContent = this.pairHint.textContent = '';
    this.pairCode.hidden = this.promptCopy.hidden = this.approve.hidden = true;
    this.fingerprint = undefined;
  }

  private async pairingPost(path: string, value: unknown): Promise<Response> {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value), signal: AbortSignal.timeout(9000) });
  }

  private async startPairing(): Promise<void> {
    const name = this.pairName.value.trim();
    if (!name) { this.pairName.focus(); return; }
    const nonce = ++this.nonce;
    this.stopPairing();
    this.pair.disabled = true;
    try {
      const response = await this.pairingPost('/api/dot/pair/open', { name });
      if (!response.ok) throw new Error();
      const { code, expiresAt } = await response.json();
      if (nonce !== this.nonce) return;
      if (typeof code !== 'string' || typeof expiresAt !== 'number') throw new Error();
      this.pairCode.textContent = code;
      this.pairCode.hidden = this.promptCopy.hidden = false;
      this.pairHint.textContent = tr('Enable the BitBuddies plugin for your Dot in ChatGPT and give it this code.');
      this.watchPairing(nonce, expiresAt);
    } catch { if (nonce === this.nonce) this.pairHint.textContent = tr('Could not start pairing.'); }
    finally { this.pair.disabled = false; }
  }

  private watchPairing(nonce: number, expiresAt: number): void {
    this.pairTimer = setTimeout(async () => {
      if (nonce !== this.nonce || !this.el.open) return;
      if (Date.now() >= expiresAt) { this.stopPairing(); this.pairHint.textContent = tr('The code expired. Get a new one.'); return; }
      try {
        const response = await fetch('/api/dot/pair/poll', { cache: 'no-store', signal: AbortSignal.timeout(7000) });
        const value = response.ok ? await response.json() : {};
        if (nonce !== this.nonce) return;
        if (value.status === 'claimed' && /^[A-F0-9]{6}$/.test(value.fingerprint)) {
          this.fingerprint = value.fingerprint;
          this.pairHint.textContent = tr('Confirm only if ChatGPT shows this same fingerprint: {0}', [value.fingerprint]);
          this.approve.hidden = false;
        }
      } catch { /* The same pairing can be polled again until its expiry. */ }
      if (nonce === this.nonce) this.watchPairing(nonce, expiresAt);
    }, 2200);
  }

  private async copyPairing(): Promise<void> {
    if (!this.pairCode.textContent) return;
    try {
      await navigator.clipboard.writeText(tr('Use the BitBuddies plugin to pair my office with code {0}.', [this.pairCode.textContent]));
      this.pairHint.textContent = tr('Pairing instructions copied.');
    } catch { /* The short code remains visible and can be copied manually. */ }
  }

  private async confirmPairing(): Promise<void> {
    if (!this.fingerprint) return;
    const nonce = this.nonce;
    this.approve.disabled = true;
    try {
      const response = await this.pairingPost('/api/dot/pair/confirm', { fingerprint: this.fingerprint });
      if (!response.ok) throw new Error();
      if (nonce === this.nonce) await this.refresh();
    } catch { if (nonce === this.nonce) this.pairHint.textContent = tr('Could not confirm the office.'); }
    finally { this.approve.disabled = false; }
  }

  private async unlink(): Promise<void> {
    if (!window.confirm(tr('Disconnect the Dot from this office?'))) return;
    const nonce = this.nonce;
    this.disconnect.disabled = true;
    try {
      const response = await this.pairingPost('/api/dot/unlink', {});
      if (!response.ok) throw new Error();
      if (nonce === this.nonce) await this.refresh();
    } catch { if (nonce === this.nonce) this.status.textContent = tr('Could not disconnect the Dot.'); }
    finally { this.disconnect.disabled = false; }
  }

  private dropBitmap(): void {
    this.bitmap?.close();
    this.bitmap = undefined;
    this.crop.hidden = true;
  }

  private async import(file: Blob): Promise<void> {
    if (!this.binding || this.saving) return;
    const nonce = ++this.nonce;
    try {
      const bitmap = await openCapture(file);
      if (nonce !== this.nonce) { bitmap.close(); return; }
      this.dropBitmap();
      this.bitmap = bitmap;
      this.zoom.value = '1';
      this.panX.value = this.panY.value = '0';
      this.crop.hidden = false;
      this.cropCapture();
    } catch {
      if (nonce === this.nonce) this.status.textContent = tr('Choose a valid PNG of your Dot, up to 8 MB.');
    }
  }

  private cropCapture(): void {
    const bitmap = this.bitmap;
    if (!bitmap || this.saving) return;
    const sample = document.createElement('canvas');
    const edge = sample.width = sample.height = DOT_AVATAR_EDGE;
    const ctx = sample.getContext('2d');
    if (!ctx) return;
    const size = Math.min(bitmap.width, bitmap.height) / this.zoom.valueAsNumber;
    ctx.drawImage(bitmap, (bitmap.width - size) * (1 + this.panX.valueAsNumber) / 2,
      (bitmap.height - size) * (1 + this.panY.valueAsNumber) / 2, size, size, 0, 0, edge, edge);
    const pixels = normalizeDotAvatar(ctx.getImageData(0, 0, edge, edge).data);
    this.choose(pixels ? { kind: 'imported', pixels, body: dotBody(this.candidate) } : undefined);
    this.status.textContent = pixels ? tr('Review the pixel art before saving.') : tr('Adjust the crop so the Dot is visible.');
  }

  private choose(style?: DotAppearance): void {
    this.candidate = style;
    this.neutral.disabled = this.salazar.disabled = this.dress.disabled = this.file.disabled = !this.binding || this.saving;
    this.save.disabled = !this.binding || !style || this.saving;
    this.neutral.setAttribute('aria-pressed', String(style?.kind === 'neutral'));
    this.salazar.setAttribute('aria-pressed', String(style?.kind === 'salazar'));
    const ctx = this.sprite.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.sprite.width, this.sprite.height);
    if (!style) return;
    const variant = style.kind === 'salazar' ? 'salazar' : undefined;
    const dotAvatar = style.kind === 'imported' ? readDotAvatarPixels(style.pixels) : undefined;
    const appearance = bitbuddiesAppearance(13, variant ? { look: 'm', parts: SALAZAR_PARTS } : dotBody(style) ?? { look: 'm' });
    const frame = officeCharacterSprite({ appearance, variant, dotAvatar, dir: 'down', pose: 'stand', frame: 0 });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame.canvas, 0, 0, this.sprite.width, this.sprite.height);
  }

  private async persist(): Promise<void> {
    const appearance = this.candidate, binding = this.binding;
    if (!appearance || !binding || this.saving) return;
    const nonce = this.nonce;
    this.saving = true;
    this.choose(appearance);
    try {
      const res = await fetch('/api/dot/appearance', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ binding, appearance }), signal: AbortSignal.timeout(6000) });
      if (nonce !== this.nonce) return;
      if (res.status === 409) { await this.refresh(); return; }
      if (!res.ok) throw new Error();
      this.status.textContent = tr('Saved');
    } catch { if (nonce === this.nonce) this.status.textContent = tr('Could not save your Dot’s appearance.'); }
    finally { this.saving = false; if (this.el.open) this.choose(this.candidate); }
  }
}
