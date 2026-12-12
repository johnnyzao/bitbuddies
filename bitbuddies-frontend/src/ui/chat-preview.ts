// The web preview of a conversation: a card in the turn where the agent opened it, and the page beside
// the chat. The page lives on its own port, so the panel only knows what the page reports about itself.
import type { PreviewInfo } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { onHost, ownerAccess } from '../net/access';
import { openPreviewTab, previewLink } from '../net/preview-client';
import { applyIcon } from './circuit-icons';
import { linkPath, previewAddress, previewFace, previewsFor, readPageReport, resolvePreviewUrl, type PageReport, type PreviewFace, type PreviewScope } from './chat-preview-model';
import { PreviewRequest } from './chat-preview-request';
import type { UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom';
import { ICONS, type IconKey } from './icons';
import './chat-preview.css';

const REFRESH_MS = 5_000;
const RELOAD_MS = 4_000;
const NARROW = 820;
const WIDTH_KEY = 'bitbuddies.chat-preview.width';
const WIDTH = { min: 30, max: 72, rest: 56 };
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock';
const START: PageReport = { route: '/', back: false, forward: false };

const faceLabel = (face: PreviewFace): string => ({
  starting: tr('Starting'), ready: tr('Available'), updating: tr('Updating'), offline: tr('Unavailable'), 'compile-error': tr('Compilation failed'),
})[face];

const address = (preview: PreviewInfo): string => preview.origin ?? previewAddress(preview, onHost(), location.hostname);

function browserIcon(): HTMLElement {
  const icon = h('span', { class: 'ui-chat-preview__art', attrs: { 'aria-hidden': 'true' } });
  applyIcon(icon, ['activity', 'browser']);
  return icon;
}

/** Reads the previews while a conversation is open. It keeps asking only when there is one to watch. */
class PreviewFeed {
  private list: PreviewInfo[] = [];
  private signature = '[]';
  private fetched = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private loading?: Promise<void>;

  constructor(private readonly changed: () => void, private readonly demo: () => boolean) {}

  read(): readonly PreviewInfo[] {
    if (this.demo() || !ownerAccess()) return [];
    this.plan();
    return this.list;
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  refresh(): Promise<void> {
    this.stop();
    return this.loading ??= fetch('/api/previews', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15_000) })
      .then(response => response.ok ? response.json() as Promise<{ previews: PreviewInfo[] }> : undefined)
      .then(body => {
        const signature = body && JSON.stringify(body.previews);
        if (!body || !signature || signature === this.signature) return;
        this.list = body.previews;
        this.signature = signature;
        this.changed();
      })
      .catch(() => { /* The office connection notice already covers an unreachable office. */ })
      .finally(() => {
        this.loading = undefined;
        this.fetched = Date.now();
        if (this.list.length) this.changed();
      });
  }

  private plan(): void {
    if (this.timer !== undefined || this.loading) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (document.hidden) {
        this.fetched = Date.now();
        this.plan();
      } else void this.refresh();
    }, Math.max(0, this.fetched + REFRESH_MS - Date.now()));
  }
}

interface CardActions {
  toggle(id: string): void;
  retry(): void;
  external(id: string): void;
}

class PreviewCard {
  readonly el: HTMLElement;
  private readonly title = h('strong');
  private readonly state = h('span', { class: 'ui-chat-preview__state' });
  private readonly place = h('code');
  private readonly main: HTMLButtonElement;
  private readonly external: HTMLButtonElement;
  private readonly thumb: HTMLElement;
  private visible = false;
  private loaded = false;
  private offline = false;

  constructor(private readonly id: string, actions: CardActions) {
    this.main = h('button', { type: 'button', class: 'ui-btn ui-chat-preview__main bb-press', on: { click: () => this.offline ? actions.retry() : actions.toggle(id) } });
    this.external = h('button', { type: 'button', class: 'ui-btn bb-press', title: tr('Open in the browser'),
      attrs: { 'aria-label': tr('Open in the browser') }, on: { click: () => actions.external(id) } });
    this.external.innerHTML = ICONS.external;
    // The thumbnail is a shortcut for the pointer. The button below it does the same for everyone.
    this.thumb = h('div', { class: 'ui-chat-preview__thumb', hidden: true, attrs: { 'aria-hidden': 'true' }, on: { click: () => actions.toggle(id) } });
    this.el = h('section', { class: 'ui-chat-preview__card', attrs: { 'aria-label': tr('Web preview'), 'data-preview': id } }, this.thumb,
      h('div', { class: 'ui-chat-preview__row' }, browserIcon(),
        h('div', { class: 'ui-chat-preview__text' }, this.title, h('div', { class: 'ui-chat-preview__meta' }, this.state, this.place)),
        h('div', { class: 'ui-chat-preview__actions' }, this.main, this.external)));
    if (typeof IntersectionObserver === 'function') new IntersectionObserver(entries => {
      this.visible = entries.at(-1)?.isIntersecting ?? false;
      this.load();
    }, { rootMargin: '200px' }).observe(this.el);
  }

  focus(): void { this.main.focus({ preventScroll: true }); }

  update(preview: PreviewInfo, face: PreviewFace, open: boolean, narrow: boolean): void {
    this.el.dataset.state = face;
    this.offline = face === 'offline';
    setText(this.title, preview.label);
    setText(this.state, faceLabel(face));
    setText(this.place, address(preview));
    const closes = open && !narrow && !this.offline;
    setText(this.main, this.offline ? tr('Try again') : closes ? tr('Close page') : open ? tr('Show page') : tr('Open'));
    this.main.classList.toggle('is-primary', !closes);
    this.external.disabled = preview.state !== 'ready';
    if (preview.state !== 'ready') {
      this.loaded = false;
      setHidden(this.thumb, true);
    } else if (!this.loaded) setHidden(this.thumb, false);
    this.load();
  }

  /** Loads the page once, when the card comes into view, and again after the server was away. */
  private load(): void {
    if (this.loaded || !this.visible || this.thumb.hidden) return;
    this.loaded = true;
    previewLink(this.id, '/').then(url => {
      this.thumb.replaceChildren(h('iframe', { tabIndex: -1, attrs: { src: url, sandbox: 'allow-scripts allow-same-origin', scrolling: 'no', referrerpolicy: 'no-referrer' } }));
    }, () => { setHidden(this.thumb, true); });
  }
}

export interface PreviewLayout {
  open: boolean;
  narrow: boolean;
}

export class ChatPreview {
  /** Conversation and page tabs, for a chat too narrow to show both. */
  readonly tabs: HTMLElement;
  readonly grip: HTMLElement;
  readonly panel: HTMLElement;
  readonly urlButton: HTMLButtonElement;
  readonly urlForm: HTMLFormElement;
  private readonly feed: PreviewFeed;
  private readonly cards = new Map<string, PreviewCard>();
  private readonly title = h('h2');
  private readonly state = h('span', { class: 'ui-chat-preview__state' });
  private readonly place = h('span', { class: 'ui-chat-preview__address' });
  private readonly urlInput = h('input', { type: 'text', attrs: { 'aria-label': tr('Preview URL'), inputmode: 'url', autocomplete: 'off', maxlength: 2500 } });
  private readonly urlMessage = h('p', { class: 'ui-chat-preview__url-message', role: 'status' });
  private readonly diagnostic = h('p', { class: 'ui-chat-preview__diagnostic', hidden: true, role: 'status' });
  private urlTurn = 0;
  private readonly coverArt = browserIcon();
  private readonly coverTitle = h('h3');
  private readonly coverText = h('p');
  private readonly retryButton: HTMLButtonElement;
  private readonly cover: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly request: PreviewRequest;
  private readonly buttons: Record<'back' | 'forward' | 'reload' | 'external' | 'expand', HTMLButtonElement>;
  private readonly chatTab: HTMLButtonElement;
  private readonly pageTab: HTMLButtonElement;
  private root?: HTMLElement;
  private shown: PreviewInfo[] = [];
  private selected?: string;
  private staticRevision?: number;
  private open = false;
  private full = false;
  private narrow = false;
  private view: 'chat' | 'page' = 'chat';
  private frame?: HTMLIFrameElement;
  private origin = '';
  /** The page reported its route, so it can also go back and reload by itself. */
  private bridged = false;
  private page = { ...START };
  private reloading = false;
  private failed = false;
  private wasReady = false;
  private turn = 0;
  private reloadTimer?: ReturnType<typeof setTimeout>;
  private scope?: PreviewScope;
  private writable = false;

  constructor(private readonly ctx: UiContext, private readonly layoutChanged: () => void, append: (session: string, text: string) => boolean) {
    this.feed = new PreviewFeed(() => ctx.invalidate(), () => ctx.store.mock);
    const tool = (icon: IconKey, label: string, click: () => void) => iconButton(ICONS[icon], label, click, 'ui-icon-btn--sm');
    this.buttons = {
      back: tool('chevronLeft', tr('Go back'), () => this.move('back')),
      forward: tool('chevronRight', tr('Go forward'), () => this.move('forward')),
      reload: tool('reload', tr('Reload'), () => this.reload()),
      expand: tool('maximize', tr('Expand the page'), () => { this.full = !this.full; this.sync(); }),
      external: h('button', { type: 'button', class: 'ui-btn bb-press', title: tr('Open in the browser'), on: { click: () => { if (this.selected) this.external(this.selected); } } }),
    };
    this.buttons.external.innerHTML = ICONS.external;
    this.buttons.external.append(h('span', { text: tr('Open in the browser') }));
    this.urlButton = iconButton(ICONS.external, tr('Open preview URL'), () => {
      if (!this.urlForm.hidden) { this.closeUrl(true); return; }
      setHidden(this.urlForm, false);
      setAttr(this.urlButton, 'aria-expanded', 'true');
      this.urlInput.focus();
    }, 'ui-icon-btn--sm');
    setHidden(this.urlButton, true);
    setAttr(this.urlButton, 'aria-expanded', 'false');
    this.urlForm = h('form', { class: 'ui-chat-preview__url', hidden: true, on: {
      submit: event => { event.preventDefault(); void this.openUrl(); },
      keydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closeUrl(true); } },
    } }, h('label', {}, tr('Preview URL'), this.urlInput), h('button', { type: 'submit', class: 'ui-btn bb-press', text: tr('Open page') }), this.urlMessage);
    this.retryButton = h('button', { type: 'button', class: 'ui-btn is-primary bb-press', text: tr('Try again'), on: { click: () => this.retry() } });
    this.cover = h('div', { class: 'ui-chat-preview__cover', role: 'status' }, this.coverArt, this.coverTitle, this.coverText, this.retryButton);
    this.stage = h('div', { class: 'ui-chat-preview__stage' }, this.cover);
    this.panel = h('section', { class: 'ui-chat-preview', hidden: true, attrs: { 'aria-label': tr('Web preview') } },
      h('header', { class: 'ui-chat-preview__head' }, browserIcon(), this.title, this.state, this.buttons.expand,
        tool('close', tr('Close the preview'), () => this.close())),
      h('div', { class: 'ui-chat-preview__tools' }, this.buttons.back, this.buttons.forward, this.buttons.reload, this.place, this.buttons.external),
      this.diagnostic, this.stage);
    this.request = new PreviewRequest(this.stage, (session, text) => {
      if (this.scope?.sessionId !== session || !this.writable) return false;
      if (this.full || this.narrow) {
        this.full = false;
        this.view = 'chat';
        this.sync();
      }
      return append(session, text);
    }, ctx.signal);
    this.stage.before(this.request.controls);
    const tab = (label: string, view: 'chat' | 'page') => h('button', { type: 'button', text: label, on: { click: () => {
      if (view === 'chat') this.request.pause();
      this.view = view;
      this.sync();
    } } });
    this.chatTab = tab(tr('Conversation'), 'chat');
    this.pageTab = tab(tr('Page'), 'page');
    this.tabs = h('nav', { class: 'ui-chat-preview__tabs', hidden: true, attrs: { 'aria-label': tr('Conversation and page') } }, this.chatTab, this.pageTab);
    this.grip = h('div', { class: 'ui-chat-preview__grip', role: 'separator', tabIndex: 0, hidden: true,
      attrs: { 'aria-orientation': 'vertical', 'aria-label': tr('Preview width'), 'aria-valuemin': WIDTH.min, 'aria-valuemax': WIDTH.max } });
    this.bindGrip();
    addEventListener('message', event => this.hear(event), { signal: ctx.signal });
    ctx.signal?.addEventListener('abort', () => this.stop(), { once: true });
  }

  /** `root` is the chat center: the panel measures it, because the chat can float over the office. */
  attach(root: HTMLElement): void {
    this.root = root;
    let saved = 0;
    try { saved = Number(localStorage.getItem(WIDTH_KEY)) || 0; } catch { /* Private browsing keeps the default. */ }
    this.resize(saved || WIDTH.rest, false);
    // In its own tab the chat has no office shortcuts around it, so the page handles its own Escape.
    for (const part of [this.panel, this.grip, this.tabs]) part.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || !this.escape()) return;
      event.preventDefault();
      event.stopPropagation();
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
      const narrow = root.clientWidth > 0 && root.clientWidth < NARROW;
      if (narrow === this.narrow) return;
      this.narrow = narrow;
      this.sync();
    }).observe(root);
  }

  get layout(): PreviewLayout { return { open: this.open, narrow: this.narrow }; }

  /** Paints the previews of this conversation and returns their cards with the moment each one appeared. */
  render(scope: PreviewScope | undefined, writable: boolean): { el: HTMLElement; at: number }[] {
    if (this.scope?.teamId !== scope?.teamId || this.scope?.sessionId !== scope?.sessionId || this.scope?.folder !== scope?.folder) {
      this.closeUrl();
      if (!scope?.teamId || scope.teamId !== this.scope?.teamId) this.forget();
    }
    this.scope = scope;
    this.writable = writable;
    this.shown = previewsFor(this.feed.read(), scope);
    const canOpenUrl = !!scope && ownerAccess() && !this.ctx.store.mock;
    setHidden(this.urlButton, !canOpenUrl);
    if (!canOpenUrl && !this.urlForm.hidden) this.closeUrl();
    for (const [id, card] of this.cards) if (!this.shown.some(preview => preview.id === id)) {
      card.el.remove();
      this.cards.delete(id);
    }
    const preview = this.shown.find(item => item.id === this.selected);
    if (this.selected && !preview) this.forget();
    if (preview) {
      if (preview.state !== 'ready') {
        this.wasReady = this.failed = false;
        this.page.diagnostic = undefined;
      }
      else if (this.open && !this.reloading && !this.failed && (
        !this.wasReady || !this.frame || preview.revision !== this.staticRevision
      )) {
        this.wasReady = true;
        void this.load();
      }
      this.paint(preview);
    }
    return this.shown.map(item => {
      let card = this.cards.get(item.id);
      if (!card) this.cards.set(item.id, card = new PreviewCard(item.id, {
        toggle: id => this.toggle(id), retry: () => { void this.feed.refresh(); }, external: id => this.external(id),
      }));
      const open = this.open && this.selected === item.id;
      card.update(item, previewFace(item, open && this.reloading, open ? this.diagnosticFor(item) : undefined), open, this.narrow);
      return { el: card.el, at: item.created };
    });
  }

  /** The chat closed: the page goes with it. */
  stop(): void {
    this.feed.stop();
    this.closeUrl();
    this.forget();
  }

  private closeUrl(focus = false): void {
    this.urlTurn++;
    this.urlInput.value = '';
    setText(this.urlMessage, '');
    setHidden(this.urlForm, true);
    setAttr(this.urlButton, 'aria-expanded', 'false');
    if (focus) this.urlButton.focus();
  }

  private async openUrl(): Promise<void> {
    if (!this.scope || !ownerAccess()) return;
    const url = this.urlInput.value;
    const turn = ++this.urlTurn;
    const office = new URL(location.href);
    let target = resolvePreviewUrl(url, this.shown, office);
    if (!target) {
      await this.feed.refresh();
      if (turn !== this.urlTurn || url !== this.urlInput.value || !this.scope || !ownerAccess()) return;
      this.shown = previewsFor(this.feed.read(), this.scope);
      target = resolvePreviewUrl(url, this.shown, office);
    }
    if (!target) {
      setText(this.urlMessage, tr('Paste the URL of a preview registered for this conversation.'));
      return;
    }
    this.closeUrl(true);
    this.forget();
    this.selected = target.id;
    this.page = { ...START, route: target.route };
    this.toggle(target.id);
  }

  async openForSession(session: string): Promise<boolean> {
    if (!ownerAccess() || this.scope?.sessionId !== session) return false;
    await this.feed.refresh();
    if (this.scope?.sessionId !== session) return false;
    const preview = this.feed.read().filter(item => item.session === session).sort((a, b) => b.created - a.created)[0];
    if (!preview) return false;
    if (!this.open || this.selected !== preview.id) this.toggle(preview.id);
    this.ctx.invalidate();
    return true;
  }

  escape(): boolean {
    if (!this.open || (this.narrow && this.view === 'chat')) return false;
    if (this.request.escape()) return true;
    if (this.full && !this.narrow) {
      this.full = false;
      this.sync();
    } else this.close();
    return true;
  }

  private toggle(id: string): void {
    if (this.open && this.selected === id && !this.narrow) {
      this.close();
      return;
    }
    if (this.selected !== id) {
      this.forget();
      this.selected = id;
    }
    this.open = true;
    this.view = 'page';
    this.sync();
    this.panel.animate?.([{ opacity: .65, translate: '10px 0' }, { opacity: 1, translate: '0 0' }], { duration: 190, easing: 'ease-out' });
  }

  /** Hides the page without unloading it, so opening it again finds it as it was. */
  private close(): void {
    this.request.pause();
    this.open = this.full = false;
    this.view = 'chat';
    this.sync();
    if (this.selected) this.cards.get(this.selected)?.focus();
  }

  private forget(): void {
    this.staticRevision = undefined;
    this.turn++;
    this.request.bind(undefined);
    clearTimeout(this.reloadTimer);
    this.frame?.remove();
    this.frame = this.selected = undefined;
    this.page = { ...START };
    this.origin = '';
    this.bridged = this.reloading = this.failed = this.wasReady = false;
    if (!this.open) return;
    this.open = this.full = false;
    this.view = 'chat';
    this.sync();
  }

  private sync(): void {
    const page = this.open && (!this.narrow || this.view === 'page');
    setHidden(this.panel, !page);
    setHidden(this.grip, !this.open || this.narrow || this.full);
    setHidden(this.tabs, !this.open || !this.narrow);
    setAttr(this.chatTab, 'aria-pressed', String(this.view === 'chat'));
    setAttr(this.pageTab, 'aria-pressed', String(this.view === 'page'));
    this.root?.classList.toggle('is-preview-open', this.open && !this.narrow);
    this.root?.classList.toggle('is-preview-alone', page && (this.narrow || this.full));
    const label = this.full ? tr('Show the conversation again') : tr('Expand the page');
    if (this.buttons.expand.title !== label) {
      this.buttons.expand.innerHTML = this.full ? ICONS.restore : ICONS.maximize;
      setTitle(this.buttons.expand, label);
      setAttr(this.buttons.expand, 'aria-label', label);
    }
    setHidden(this.buttons.expand, this.narrow);
    this.layoutChanged();
    this.ctx.invalidate();
  }

  private diagnosticFor(preview: PreviewInfo): string | undefined {
    return preview.target === undefined ? undefined : this.page.diagnostic;
  }

  private paint(preview: PreviewInfo): void {
    const message = this.diagnosticFor(preview);
    const face = previewFace(preview, this.reloading, message);
    const ready = preview.state === 'ready';
    const live = ready && !this.failed;
    this.panel.dataset.state = face;
    setText(this.title, preview.label);
    setTitle(this.title, preview.label);
    setText(this.state, faceLabel(face));
    setText(this.diagnostic, face === 'compile-error' ? message! : '');
    setHidden(this.diagnostic, face !== 'compile-error');
    setText(this.place, address(preview) + this.page.route);
    setTitle(this.place, address(preview) + this.page.route);
    this.buttons.back.disabled = !live || !this.page.back;
    this.buttons.forward.disabled = !live || !this.page.forward;
    this.buttons.reload.disabled = !live;
    this.buttons.external.disabled = !ready;
    setHidden(this.cover, live);
    this.request.bind(this.scope && {
      session: this.scope.sessionId, preview: preview.id, project: this.scope.folder ?? this.scope.archiveProject ?? preview.project ?? undefined,
      label: preview.label, address: address(preview),
      route: this.bridged ? this.page.route : undefined, frame: this.frame, origin: this.origin,
      available: live && !!this.frame && !this.reloading,
      inspectable: this.bridged && this.page.annotation === true, writable: this.writable,
    });
    if (live) return;
    const starting = preview.state === 'starting';
    setHidden(this.coverArt, !starting);
    setHidden(this.retryButton, starting);
    setText(this.coverTitle, starting ? tr('Starting the page') : ready ? tr('The page did not open') : tr('The server stopped'));
    setText(this.coverText, starting ? tr('The agent started the server. The page opens here as soon as it answers.')
      : ready ? tr('The office did not give access to the preview. Try again.')
        : `${onHost() ? tr('Port {0} stopped answering.', [preview.target]) : tr('The office can no longer reach port {0} on its computer.', [preview.target])} ${tr('Ask the agent to start the server again.')}`);
  }

  private retry(): void {
    this.failed = this.wasReady = false;
    void this.feed.refresh().then(() => this.ctx.invalidate());
  }

  /** A new frame each time: it starts without a past, so going back never leaves the page. */
  private async load(): Promise<void> {
    const id = this.selected;
    if (!id) return;
    this.staticRevision = this.shown.find(item => item.id === id)?.revision;
    const turn = ++this.turn;
    clearTimeout(this.reloadTimer);
    this.reloading = true;
    this.bridged = false;
    try {
      const { hash } = new URL(this.page.route, 'http://preview.invalid');
      const url = await previewLink(id, linkPath(this.page.route)) + hash;
      if (turn !== this.turn) return;
      this.origin = new URL(url).origin;
      const frame = h('iframe', { attrs: { title: tr('Previewed page'), src: url, sandbox: SANDBOX, allow: 'autoplay; clipboard-write; fullscreen; gamepad', referrerpolicy: 'no-referrer' } });
      frame.addEventListener('load', () => {
        if (turn !== this.turn || this.frame !== frame) return;
        // Every document must prove its own bridge. A navigation can leave the frame on a page
        // that blocks our script, or at another origin.
        const first = !frame.dataset.loaded;
        frame.dataset.loaded = 'true';
        this.bridged = false;
        this.page.diagnostic = undefined;
        this.request.pageChanged();
        if (first) this.settle(turn);
        this.move('hello');
        this.ctx.invalidate();
      });
      if (this.frame) this.frame.replaceWith(frame);
      else this.stage.prepend(frame);
      this.frame = frame;
    } catch {
      if (turn !== this.turn) return;
      this.failed = true;
      this.settle(turn);
    }
  }

  private settle(turn: number): void {
    if (turn !== this.turn || !this.reloading) return;
    clearTimeout(this.reloadTimer);
    this.reloading = false;
    this.ctx.invalidate();
  }

  private move(step: 'back' | 'forward' | 'reload' | 'hello'): void {
    if (this.origin) this.frame?.contentWindow?.postMessage({ bitbuddiesPreview: step }, this.origin);
  }

  private reload(): void {
    if (this.bridged) {
      this.reloading = true;
      this.move('reload');
      // An expired session leaves the frame blank and silent: a new address brings the page back.
      const turn = this.turn;
      clearTimeout(this.reloadTimer);
      this.reloadTimer = setTimeout(() => { if (turn === this.turn && this.reloading) void this.load(); }, RELOAD_MS);
    } else void this.load();
    this.ctx.invalidate();
  }

  private hear(event: MessageEvent): void {
    if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== this.origin) return;
    if (this.request.hear(event.data)) return;
    const report = readPageReport(event.data);
    if (!report) return;
    this.page = report;
    this.bridged = true;
    this.settle(this.turn);
    this.ctx.invalidate();
  }

  private external(id: string): void {
    const preview = this.shown.find(item => item.id === id);
    if (!preview) return;
    const route = this.selected === id ? this.page.route : '/';
    if (onHost() && preview.target !== undefined) {
      open(`http://localhost:${preview.target}${route}`, '_blank', 'noopener');
      return;
    }
    void openPreviewTab(() => previewLink(id, linkPath(route))).catch(() => {
      this.ctx.announce(tr('The page did not open'));
    });
  }

  private resize(percent: number, save: boolean): void {
    const width = Math.round(Math.max(WIDTH.min, Math.min(WIDTH.max, percent)));
    this.root?.style.setProperty('--preview-width', `${width}%`);
    setAttr(this.grip, 'aria-valuenow', String(width));
    if (save) try { localStorage.setItem(WIDTH_KEY, String(width)); } catch { /* The width still applies now. */ }
  }

  private bindGrip(): void {
    const { grip } = this;
    const width = () => Number(grip.getAttribute('aria-valuenow'));
    const dragging = () => this.root?.classList.contains('is-preview-dragging') ?? false;
    const stop = () => {
      if (!dragging()) return;
      this.root?.classList.remove('is-preview-dragging');
      this.resize(width(), true);
    };
    grip.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      grip.setPointerCapture(event.pointerId);
      this.root?.classList.add('is-preview-dragging');
    });
    grip.addEventListener('pointermove', event => {
      const frame = grip.parentElement?.getBoundingClientRect();
      if (frame?.width && dragging()) this.resize((frame.right - event.clientX) / frame.width * 100, false);
    });
    grip.addEventListener('pointerup', stop);
    grip.addEventListener('pointercancel', stop);
    grip.addEventListener('keydown', event => {
      const step = event.key === 'ArrowLeft' ? 3 : event.key === 'ArrowRight' ? -3 : 0;
      if (!step) return;
      event.preventDefault();
      this.resize(width() + step, true);
    });
  }
}
