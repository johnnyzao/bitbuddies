import { tr } from '../../../shared/i18n';
import type { UpdateStatus } from '../../../shared/types';
import { ownerAccess } from '../net/access';
import type { Rect } from '../art/api';
import mailboxArt from '../art/release-mailbox.svg';
import type { createWorld } from '../world';
import { MAIL_TIMING } from '../world/release-mail-motion';
import type { UiComponent, UiContext } from './context';
import { applyIcon } from './circuit-icons';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { mountOfficeSurface } from './office-surface-launch';
import { safeLocalStorage } from './prefs';
import { deliveredAt, mailIsDue, nextMailRecord, RELEASE_MAIL_STORAGE, ReleaseMailMemory } from './release-mail-state';
import { safeGithubUrl, updateStatusLine, versionInfo } from './release-state';
import './release-mail.css';

const dialogId = 'ui-release-mail';
const demoReport: UpdateStatus = { state: 'ok', available: true, latest: '1.2.0', repo: 'demo' };
const action = (text: string, run: () => void, primary = false) => h('button', {
  type: 'button', text, class: primary ? 'ui-btn ui-btn--primary' : 'ui-btn', on: { click: run },
});

type Surface = ReturnType<typeof createWorld>['releaseMailbox'];
type Letter = { key: string; installed: string; version: string; report: UpdateStatus };

export class ReleaseMail implements UiComponent {
  readonly el: HTMLDialogElement;
  readonly button: HTMLButtonElement;
  private readonly trigger: HTMLButtonElement;
  private readonly heading = h('h2', { attrs: { id: 'ui-release-mail-title' } });
  private readonly first = h('span');
  private readonly second = h('span');
  private readonly current = h('dd');
  private readonly published = h('dd');
  private readonly status = h('p', { class: 'ui-release-mail__status' });
  private readonly contents = h('div', { hidden: true });
  private readonly empty = h('div', { class: 'ui-release-mail__empty', hidden: true },
    h('div', { class: 'ui-release-mail__empty-stage', attrs: { 'aria-hidden': 'true' } },
      h('img', { attrs: { src: mailboxArt, alt: '', width: 56, height: 68 } }),
      h('span', { class: 'ui-release-mail__empty-dots' }, h('i'), h('i'), h('i'))));
  private readonly transit = h('p', { class: 'ui-release-mail__transit', hidden: true, text: tr('The courier is on the way.') });
  private readonly notes = h('a', { class: 'ui-link-btn', text: tr('Release notes'),
    attrs: { target: '_blank', rel: 'noopener noreferrer' } });
  private readonly later = action(tr('Read later'), () => this.file('later'));
  private readonly mark = action(tr('Mark as read'), () => this.file('read'), true);
  private readonly memory: ReleaseMailMemory;
  private readonly demo: boolean;
  private availableLetter?: Letter;
  private deliveryInProgress = false;
  private opener?: HTMLElement;
  private bounds: Rect | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private announced?: string;
  private mailboxVisible = false;

  constructor(private readonly ctx: UiContext, private readonly surface: Surface) {
    this.demo = ctx.store.mock && new URLSearchParams(location.search).get('releaseMail') === '1';
    this.memory = new ReleaseMailMemory(ctx.store.mock ? null : safeLocalStorage());
    const stamp = h('span', { attrs: { 'aria-hidden': 'true' } });
    applyIcon(stamp, ['activity', 'message']);
    this.button = h('button', { type: 'button', class: 'ui-icon-btn ui-release-mail__launch', hidden: true,
      title: tr('Release mail'), attrs: { 'aria-label': tr('Release mail') }, on: { click: () => this.open(this.button) } }, stamp);
    this.trigger = h('button', { type: 'button', class: 'ui-release-mail__map', hidden: true,
      attrs: { 'aria-label': tr('Release mailbox') }, title: tr('Release mailbox'), on: { click: () => this.open(this.trigger) } });
    for (const button of [this.button, this.trigger]) {
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', dialogId);
    }
    const crest = h('span', { class: 'ui-release-mail__stamp', attrs: { 'aria-hidden': 'true' } });
    applyIcon(crest, ['activity', 'message']);
    const about = action(tr('How to update'), () => {
      this.el.close('about');
      this.ctx.openAbout();
    });
    this.contents.append(crest,
      h('div', { class: 'ui-release-mail__dialogue' }, this.speech('zero', 'Gelo', this.first), this.speech('one', 'INKEDJAPAN++', this.second)),
      h('dl', { class: 'ui-release-mail__versions' },
        h('div', {}, h('dt', { text: tr('Installed version') }), this.current),
        h('div', {}, h('dt', { text: tr('Published version') }), this.published)),
      this.status, h('div', { class: 'ui-release-mail__links' }, this.notes, this.demo ? null : about));
    this.el = h('dialog', { class: 'ui-dialog ui-release-mail', attrs: { id: dialogId, 'aria-labelledby': this.heading.id } },
      h('header', { class: 'ui-dialog__head' }, h('span', { text: tr('Release mail') }),
        iconButton(ICONS.close, tr('Close'), () => this.el.close(), 'ui-icon-btn--sm')),
      h('div', { class: 'ui-release-mail__body' }, this.empty, this.heading, this.transit, this.contents),
      h('footer', { class: 'ui-release-mail__actions' }, this.later, this.mark));
    this.el.addEventListener('close', () => {
      if (this.el.returnValue !== 'about') {
        const opener = this.opener;
        (opener?.checkVisibility() ? opener : this.button.checkVisibility() ? this.button : undefined)?.focus({ preventScroll: true });
      }
      this.render();
    });
    mountOfficeSurface(ctx.root, this.trigger);
    surface.onPosition(bounds => { this.bounds = bounds; this.place(); });
    window.addEventListener('storage', event => {
      if (event.key?.startsWith(RELEASE_MAIL_STORAGE)) this.render();
    }, { signal: ctx.signal });
    ctx.signal?.addEventListener('abort', () => {
      clearTimeout(this.timer);
      this.trigger.remove();
      this.surface.show(null);
      if (this.el.open) this.el.close();
    }, { once: true });
  }

  private speech(side: 'zero' | 'one', name: string, text: HTMLElement) {
    return h('div', { class: `ui-release-mail__line ui-release-mail__line--${side}` },
      h('span', { class: `ui-release-mail__bit ui-release-mail__bit--${side}`, attrs: { 'aria-hidden': 'true' } }),
      h('p', {}, h('strong', { text: name }), text));
  }

  private place() {
    const rect = this.bounds;
    setHidden(this.trigger, !this.mailboxVisible || !rect);
    if (!rect) return;
    const x = Math.round(rect.x + rect.w / 2);
    const y = Math.round(rect.y + rect.h / 2);
    const width = Math.max(26, Math.round(rect.w));
    const height = Math.max(34, Math.round(rect.h));
    const style = `${x}px ${y}px ${width}px ${height}px`;
    if (this.trigger.dataset.position === style) return;
    this.trigger.dataset.position = style;
    Object.assign(this.trigger.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
  }

  private liveLetter(): Letter | undefined {
    const reading = this.demo ? { version: '1.1.0', updates: demoReport } : versionInfo(this.ctx.store.liveSnapshot);
    const report = reading?.updates;
    const version = report?.latest;
    if (!reading || !report?.available || !version) return;
    // Browser storage already scopes the office origin. Include the distribution channel and release.
    return { key: JSON.stringify([report.repo ?? '', version]), installed: reading.version, version, report };
  }

  render() {
    if (this.ctx.signal?.aborted) return;
    clearTimeout(this.timer);
    const { store, root } = this.ctx;
    const permitted = this.demo || (!store.mock && ownerAccess());
    this.mailboxVisible = permitted && !store.replaying;
    const letter = this.mailboxVisible ? this.liveLetter() : undefined;
    const now = Date.now();
    let record = letter && this.memory.read(letter.key);
    const fresh = this.demo || (store.connection === 'open' && letter?.report.state === 'ok');
    if (letter && fresh && !document.hidden && !root.hidden && !document.querySelector('dialog:modal') && mailIsDue(record, now)) {
      record = nextMailRecord(record, now);
      this.memory.write(letter.key, record);
    }
    const delivery = record ? deliveredAt(record, now) : null;
    const unread = !!letter && !record?.disposition && delivery !== null;
    const tripAt = record && !record.disposition && now >= record.sentAt && now - record.sentAt < MAIL_TIMING.end ? record.sentAt : null;
    this.surface.show(this.mailboxVisible ? { tripAt, unreadAt: unread ? delivery : null } : null);
    this.place();
    const canOpen = !!letter && ((!record && !fresh) || delivery !== null || !!record?.disposition);
    this.availableLetter = canOpen ? letter : undefined;
    this.deliveryInProgress = !!record && !canOpen;
    setHidden(this.button, !canOpen);
    this.button.classList.toggle('has-unread', unread);
    setAttr(this.trigger, 'aria-label', unread ? tr('New release in the mailbox') : tr('Release mailbox'));
    if (unread && letter && this.announced !== letter.key) {
      this.announced = letter.key;
      if (tripAt !== null && now - delivery! < 1000) this.ctx.announce(tr('New release in the mailbox'));
    }
    if (record && !record.disposition && tripAt !== null && now < tripAt + MAIL_TIMING.deposit) {
      this.timer = setTimeout(() => this.render(), tripAt + MAIL_TIMING.deposit - now);
    }
    if (this.el.open) {
      if (this.mailboxVisible) this.present(this.availableLetter, !!record?.disposition);
      else this.el.close();
    }
  }

  private open(opener: HTMLElement) {
    if (!this.mailboxVisible) return;
    this.opener = opener;
    const letter = this.availableLetter;
    this.present(letter, !!letter && !!this.memory.read(letter.key)?.disposition);
    this.el.returnValue = '';
    if (!this.el.open) this.el.showModal();
  }

  private present(letter: Letter | undefined, filed: boolean) {
    this.el.dataset.mailState = letter ? 'letter' : 'empty';
    setHidden(this.contents, !letter);
    setHidden(this.empty, !!letter);
    setHidden(this.transit, !!letter || !this.deliveryInProgress);
    setHidden(this.later, !letter || filed);
    setText(this.mark, letter && !filed ? tr('Mark as read') : tr('Close'));
    if (!letter) {
      setText(this.heading, tr('Empty mailbox'));
      return;
    }
    setText(this.heading, tr('Version {0} arrived', ['v' + letter.version]));
    setText(this.first, tr('A new BitBuddies version is ready.'));
    setText(this.second, tr('The release notes tell you what changed.'));
    setText(this.current, 'v' + letter.installed);
    setText(this.published, 'v' + letter.version);
    const message = this.demo ? tr('Example release.') : updateStatusLine(letter.installed, letter.report, this.ctx.now()).text;
    setText(this.status, message);
    const link = safeGithubUrl(letter.report.url);
    setAttr(this.notes, 'href', link);
    setHidden(this.notes, !link);
  }

  private file(disposition: 'read' | 'later') {
    if (this.availableLetter) {
      const { key } = this.availableLetter;
      const record = this.memory.read(key);
      if (!record?.disposition) this.memory.write(key, { ...(record ?? nextMailRecord(undefined, Date.now())), disposition });
    }
    this.el.close();
    this.render();
  }
}
