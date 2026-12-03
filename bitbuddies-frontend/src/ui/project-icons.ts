import { tr } from '../../../shared/i18n';
import { h, setHidden, setText } from './dom';
import './project-icons.css';

const endpoint = '/api/bitbuddies/office/project-icons';
const iconSide = 48;

export function projectPathKey(path: string): string {
  const value = path.replace(/\\/g, '/').replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\//, '').replace(/\/+$/, '');
  return /^(?:[a-z]:|\/\/)/i.test(value) ? value.toLowerCase() : value;
}

export class ProjectIcons {
  revision = 0;
  private icons = new Map<string, string>();
  private loading: Promise<void> | null = null;

  constructor(private invalidate: () => void) {}

  get(path: string): string | undefined {
    return this.icons.get(projectPathKey(path));
  }

  forRoom(path: string): string | undefined {
    let key = projectPathKey(path);
    for (let slash = key.lastIndexOf('/'); slash >= 0; slash = key.lastIndexOf('/')) {
      const pixels = this.icons.get(key);
      if (pixels) return pixels;
      key = key.slice(0, slash);
    }
    return this.icons.get(key);
  }

  load(): Promise<void> {
    this.loading ??= fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then(async response => {
        if (!response.ok) return;
        const icons = await response.json() as Record<string, string>;
        this.icons = new Map(Object.entries(icons).map(([path, pixels]) => [projectPathKey(path), pixels]));
        this.changed();
      })
      .catch(() => { /* The generic icon remains available. */ })
      .finally(() => { this.loading = null; });
    return this.loading;
  }

  async save(project: string, pixels: string | null): Promise<void> {
    const response = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project, pixels }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (!response?.ok) throw new Error(tr("Could not save the project icon."));
    const path = projectPathKey(await response.json() as string);
    await this.loading;
    if (pixels) this.icons.set(path, pixels);
    else this.icons.delete(path);
    this.changed();
  }

  private changed(): void {
    this.revision++;
    this.invalidate();
  }
}

export function createProjectIcon(): HTMLElement {
  return h('span', { class: 'ui-project-icon', attrs: { 'aria-hidden': 'true' } },
    h('span', { class: 'ui-project-icon__folder' }),
    h('canvas', { attrs: { width: iconSide, height: iconSide }, hidden: true }),
  );
}

const rendered = new WeakMap<HTMLElement, string>();

export function paintProjectIcon(icon: HTMLElement, pixels?: string): HTMLElement {
  if (rendered.get(icon) === pixels) return icon;
  const folder = icon.children[0] as HTMLElement;
  const image = icon.children[1] as HTMLCanvasElement;
  let custom = false;
  if (pixels) {
    rendered.set(icon, pixels);
    try {
      const context = image.getContext('2d');
      if (context) {
        const rgba = Uint8ClampedArray.from(atob(pixels), byte => byte.charCodeAt(0));
        context.putImageData(new ImageData(rgba, iconSide, iconSide), 0, 0);
        custom = true;
      }
    } catch { /* An unreadable image keeps the generic folder. */ }
  } else {
    rendered.delete(icon);
    image.getContext('2d')?.clearRect(0, 0, iconSide, iconSide);
  }
  setHidden(folder, custom);
  setHidden(image, !custom);
  return icon;
}

async function encodeIcon(file: File): Promise<string> {
  const invalidImage = () => new Error(tr("Choose a PNG, JPEG or WebP image up to 10 MB."));
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw invalidImage();
  }
  const image = await createImageBitmap(file).catch(() => { throw invalidImage(); });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = iconSide;
    const context = canvas.getContext('2d');
    if (!context) throw invalidImage();
    const scale = iconSide / Math.max(image.width, image.height);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    context.drawImage(image, (iconSide - width) / 2, (iconSide - height) / 2, width, height);
    return btoa(String.fromCharCode(...context.getImageData(0, 0, iconSide, iconSide).data));
  } finally {
    image.close();
  }
}

export class ProjectIconEditor {
  readonly el: HTMLElement;
  private icon = createProjectIcon();
  private input = h('input', { type: 'file', hidden: true, attrs: { accept: 'image/png,image/jpeg,image/webp' } });
  private choose = h('button', { type: 'button', class: 'cp-quiet-button', on: { click: () => this.input.click() } });
  private reset = h('button', {
    type: 'button', class: 'cp-quiet-button', text: tr("Restore default icon"),
    on: { click: () => void this.save(null) },
  });
  private status = h('span', { class: 'cp-project-icon-status', role: 'status' });
  private project = '';
  private path = '';
  private pending = false;
  private problem = '';

  constructor(private icons: ProjectIcons) {
    this.input.addEventListener('change', () => {
      const file = this.input.files?.[0];
      this.input.value = '';
      if (file) void this.save(file);
    });
    this.el = h('div', { class: 'cp-project-icon-editor', hidden: true }, this.icon, this.choose, this.reset, this.input, this.status);
  }

  render(project = '', path = ''): void {
    if (project !== this.project || path !== this.path) this.problem = '';
    this.project = project;
    this.path = path;
    setHidden(this.el, !project || !path);
    const pixels = this.icons.get(path);
    paintProjectIcon(this.icon, pixels);
    setText(this.choose, pixels ? tr("Change icon") : tr("Choose icon"));
    setHidden(this.reset, !pixels);
    this.choose.disabled = this.reset.disabled = this.pending;
    setText(this.status, this.pending ? tr("Saving icon…") : this.problem);
    setHidden(this.status, !this.pending && !this.problem);
  }

  private async save(file: File | null): Promise<void> {
    if (!this.project || !this.path || this.pending) return;
    const { project, path } = this;
    const restoreFocus = document.activeElement === this.reset || document.activeElement === this.choose;
    this.pending = true;
    this.problem = '';
    this.render(project, path);
    try {
      const pixels = file ? await encodeIcon(file) : null;
      await this.icons.save(project, pixels);
    } catch (error) {
      if (this.project === project && this.path === path) {
        this.problem = error instanceof Error ? error.message : tr("Could not save the project icon.");
      }
    } finally {
      this.pending = false;
      this.render(this.project, this.path);
      if (restoreFocus && this.path === path && document.activeElement === document.body && this.el.getClientRects().length) {
        this.choose.focus();
      }
    }
  }
}
