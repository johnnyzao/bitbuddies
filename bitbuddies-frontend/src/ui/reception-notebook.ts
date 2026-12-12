import { getLocale, tr } from '../../../shared/i18n';
import { access, onAccessChange } from '../net/access';
import type { Rect } from '../art/api';
import type { OfficeSurfaceWorld } from '../world';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { mountOfficeSurface } from './office-surface-launch';
import { PopupShell } from './popup-shell';
import { attachScrollbar } from './component-motion';
import { preferenceSwitch } from './preference-switch';
import { RECEPTION_CLOSE_MS, RECEPTION_OPEN_MS, receptionFlight } from './reception-notebook-motion';
import { focusPermission } from './permission';
import { formatNotebookDay, localNotebookDay, nextReceptionDecision, notebookDay, notebookSections, shiftNotebookDay, type ReceptionNote } from './reception-notebook-model';
import { OfficeBrief } from './office-brief';
import './reception-notebook.css';

const endpoint = '/api/reception';
const svg = 'http://www.w3.org/2000/svg';
const action = (label: string, run: () => void, primary = false) => h('button', {
  type: 'button', text: label, class: primary ? 'ui-btn ui-btn--primary' : 'ui-btn', on: { click: run },
});

export class ReceptionNotebook implements UiComponent {
  readonly el: HTMLDialogElement;
  readonly brief: OfficeBrief;
  readonly button: HTMLButtonElement;
  private readonly trigger: HTMLButtonElement;
  private readonly ink = h('span', { class: 'ui-notebook-sprite', attrs: { 'aria-hidden': 'true' } });
  private readonly alert = h('span', { text: '!', class: 'ui-notebook-alert', hidden: true, attrs: { 'aria-hidden': 'true' } });
  private readonly date = h('input', { class: 'bb-field__input ui-notebook-date', attrs: { type: 'date', 'aria-label': tr('Report date') } });
  private readonly status = h('p', { class: 'ui-notebook-status', attrs: { role: 'status' } });
  private readonly count = h('p', { class: 'ui-notebook-count' });
  private readonly results = h('div', { class: 'ui-notebook-results', attrs: { id: 'ui-reception-notebook-results' } });
  private readonly copy = action(tr('Copy daily summary'), () => void this.copyDay(), true);
  private readonly attention: HTMLButtonElement;
  private readonly shell: PopupShell;
  private readonly veil = h('div', { class: 'ui-notebook-veil', hidden: true, attrs: { 'aria-hidden': 'true' } });
  private readonly flight = h('div', { class: 'ui-notebook-flight', hidden: true, attrs: { 'aria-hidden': 'true' } },
    h('i'), h('i'), h('i'));
  private readonly inkTrail = document.createElementNS(svg, 'svg');
  private readonly traces = Array.from({ length: 3 }, () => document.createElementNS(svg, 'path'));
  private bounds: Rect | null = null;
  private notes: ReceptionNote[] = [];
  private frame = 0;
  private progress = 0;
  private aim: 0 | 1 = 0;
  private origin: Rect | null = null;
  private selecting?: string;
  private expanded?: string;
  private showExcluded = false;
  private loaded = false;
  private reading = false;
  private saving = false;
  private opener?: HTMLElement;

  constructor(private readonly ctx: UiContext, surface: OfficeSurfaceWorld, private readonly openSource: (note: ReceptionNote) => void) {
    const title = tr('Reception notebook');
    this.brief = new OfficeBrief(ctx, () => {
      this.date.value = localNotebookDay(new Date());
      this.open(this.button, false);
      this.results.scrollTop = 0;
    }, () => this.close(false));
    this.button = iconButton(ICONS.feed, title, () => this.open(this.button, false));
    this.trigger = h('button', { class: 'ui-notebook-trigger', type: 'button', hidden: true,
      attrs: { 'aria-label': title }, on: { click: () => this.aim === 1 ? this.close() : this.open(this.trigger, true) } }, this.ink, this.alert);
    for (const button of [this.button, this.trigger]) {
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'ui-reception-notebook');
      button.setAttribute('aria-expanded', 'false');
    }
    this.attention = action(tr('Needs you'), () => {
      const decision = this.pendingDecision();
      if (!decision) { this.render(); return; }
      this.close(false);
      if (decision.route === 'request') focusPermission(this.ctx, decision.agent.id);
      else this.ctx.select({ type: 'agent', id: decision.agent.id }, { focus: true });
    });
    this.attention.hidden = true;
    this.date.value = localNotebookDay(new Date());
    const changeDate = (offset: number) => {
      if (offset) this.date.value = shiftNotebookDay(this.date.value || localNotebookDay(new Date()), offset);
      this.selecting = this.expanded = undefined;
      this.results.scrollTop = 0;
      this.renderNotes();
    };
    this.date.addEventListener('change', () => changeDate(0));
    const navigation = h('div', { class: 'ui-notebook-date-group' },
      iconButton(ICONS.chevronLeft, tr('Previous day'), () => changeDate(-1), 'ui-icon-btn--sm'),
      h('label', { class: 'bb-field' }, this.date),
      iconButton(ICONS.chevronRight, tr('Next day'), () => changeDate(1), 'ui-icon-btn--sm'));
    const excludedLabel = h('span', { text: tr('Show excluded notes'), attrs: { id: 'ui-notebook-excluded-label' } });
    const excluded = preferenceSwitch(excludedLabel.id, () => {
      this.showExcluded = !this.showExcluded;
      excluded.setAttribute('aria-checked', String(this.showExcluded));
      this.renderNotes();
    });
    const scroll = attachScrollbar(this.results, title, ctx.signal);
    const heading = h('h2', { text: title, attrs: { id: 'ui-reception-notebook-title' } });
    this.el = h('dialog', { class: 'ui-dialog ui-reception-notebook', attrs: { id: 'ui-reception-notebook', 'aria-labelledby': heading.id, 'aria-modal': 'true' } },
      h('header', { class: 'ui-dialog__head' },
        h('span', { class: 'ui-notebook-mark', attrs: { 'aria-hidden': 'true' } }),
        heading, iconButton(ICONS.close, tr('Close'), () => this.close(), 'ui-icon-btn--sm')),
      h('div', { class: 'ui-notebook-tools' }, navigation,
        h('div', { class: 'ui-notebook-filter' }, excludedLabel, excluded),
        action(tr('Refresh notes'), () => void this.load()), this.attention, this.copy),
      scroll.el, h('footer', { class: 'ui-notebook-footer' }, this.count, this.status));
    this.shell = new PopupShell(this.el, () => this.close(), false, { motion: 'external' });
    this.veil.addEventListener('click', () => this.close());
    this.el.addEventListener('close', () => { if (!this.el.open && this.aim === 1) this.close(false); });
    this.inkTrail.classList.add('ui-notebook-ink-trail');
    this.inkTrail.setAttribute('aria-hidden', 'true');
    this.inkTrail.style.visibility = 'hidden';
    this.inkTrail.append(...this.traces);
    ctx.root.append(this.veil, this.inkTrail, this.flight);
    mountOfficeSurface(ctx.root, this.trigger);
    surface.onPosition(bounds => { this.bounds = bounds; this.place(); });
    onAccessChange(() => this.render());
    document.addEventListener('keydown', event => {
      if (!this.el.open || this.aim === 0) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(); }
      if (event.key === 'Tab') {
        if (this.el.inert) { event.preventDefault(); return; }
        const controls = Array.from(this.el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [role=scrollbar]'))
          .filter(control => !control.hidden && control.getClientRects().length > 0);
        const first = controls[0], last = controls.at(-1);
        if (!first || !last) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || !this.el.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !this.el.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    }, { capture: true, signal: ctx.signal });
    ctx.signal?.addEventListener('abort', () => { window.cancelAnimationFrame(this.frame); this.veil.remove(); this.inkTrail.remove(); this.flight.remove(); }, { once: true });
    this.render();
  }

  private available(): boolean { return !this.ctx.store.replaying && (this.ctx.store.mock || access().local || access().owner === true); }

  private place(): void {
    setHidden(this.trigger, !this.available() || !this.bounds);
    const rect = this.bounds;
    if (rect) {
      const x = Math.round(rect.x + rect.w / 2);
      this.trigger.style.left = `${x}px`;
      this.trigger.style.top = `${Math.round(rect.y + rect.h)}px`;
      this.trigger.style.setProperty('--notebook-width', `${Math.round(rect.w)}px`);
      this.trigger.style.setProperty('--notebook-height', `${Math.round(rect.h)}px`);
    }
  }

  render(): void {
    const available = this.available();
    setHidden(this.button, !available);
    if (!available && this.el.open) this.close(false);
    this.place();
    this.brief.render(this.el.open, this.date.value === localNotebookDay(new Date()));
    const pending = this.pendingDecision();
    setHidden(this.alert, !pending);
    setHidden(this.attention, !pending);
    this.trigger.setAttribute('aria-label', pending ? `${tr('Reception notebook')} · ${tr('Needs you')}` : tr('Reception notebook'));
  }

  private pendingDecision() {
    const { store, now, prefs } = this.ctx;
    if (!this.available() || !store.liveSnapshot || (!store.mock && store.connection !== 'open')) return;
    return nextReceptionDecision(store.liveSnapshot.agents, now(), prefs.hiddenAccounts, store.mock || access().permissions);
  }

  private paint(): void {
    const pose = receptionFlight(this.progress, this.origin, { x: window.innerWidth / 2, y: window.innerHeight / 2 });
    this.el.dataset.receptionState = this.progress === 1 ? 'open' : this.aim === 1 ? 'opening' : 'closing';
    this.el.style.opacity = String(pose.panel);
    this.el.style.transform = `translateY(${pose.panelY}px)`;
    this.veil.style.opacity = String(pose.shade);
    this.ink.style.backgroundPositionX = `${pose.deskFrame * 25}%`;
    const slip = pose.slip;
    setHidden(this.flight, !slip?.opacity);
    this.inkTrail.style.visibility = pose.trails.length ? 'visible' : 'hidden';
    if (slip?.opacity) {
      this.flight.style.opacity = String(slip.opacity);
      this.flight.style.transform = `translate3d(${slip.x}px, ${slip.y}px, 0) translate(-50%, -50%) rotate(${slip.angle}deg)`;
    }
    if (pose.trails.length) {
      this.inkTrail.style.opacity = String(slip?.trailOpacity);
      this.traces.forEach((path, index) => path.setAttribute('d', pose.trails[index]!));
    }
  }

  private animate(to: 0 | 1): void {
    window.cancelAnimationFrame(this.frame);
    this.aim = to;
    const start = this.progress;
    const duration = Math.abs(to - start) * (to === 1 ? RECEPTION_OPEN_MS : RECEPTION_CLOSE_MS);
    const begin = performance.now();
    const tick = (now: number) => {
      const p = duration ? Math.min(1, (now - begin) / duration) : 1;
      this.progress = p === 1 ? to : start + (to - start) * p;
      this.paint();
      if (p < 1) { this.frame = window.requestAnimationFrame(tick); return; }
      if (to === 0) this.finishClose();
      else {
        this.el.inert = false;
        this.el.removeAttribute('aria-hidden');
        this.el.querySelector<HTMLElement>('.ui-dialog__head button')?.focus({ preventScroll: true });
      }
    };
    tick(begin);
  }

  private open(opener: HTMLElement, fromDesk: boolean): void {
    if (!this.available() || (this.el.open && this.aim === 1)) return;
    this.opener = opener;
    if (!this.el.open) {
      this.origin = fromDesk ? this.bounds : null;
      this.progress = 0;
      this.aim = 1;
      this.renderNotes();
      this.el.inert = true;
      this.el.setAttribute('aria-hidden', 'true');
      this.shell.show();
      setHidden(this.veil, false);
      void this.load();
    }
    for (const button of [this.button, this.trigger]) button.setAttribute('aria-expanded', 'true');
    this.animate(1);
  }

  private close(motion = true): void {
    if (!this.el.open && this.progress === 0) return;
    if (this.aim === 0 && motion) return;
    if (this.progress === 1 && this.origin) this.origin = this.bounds;
    this.el.inert = true;
    this.el.setAttribute('aria-hidden', 'true');
    if (motion) this.animate(0);
    else this.finishClose();
  }

  private finishClose(): void {
    window.cancelAnimationFrame(this.frame);
    this.aim = 0;
    this.progress = 0;
    this.origin = null;
    this.paint();
    this.shell.close(true);
    setHidden(this.veil, true);
    setHidden(this.flight, true);
    for (const button of [this.button, this.trigger]) button.setAttribute('aria-expanded', 'false');
    if (this.opener?.isConnected && !this.opener.hidden) this.opener.focus({ preventScroll: true });
  }

  private async load(): Promise<void> {
    if (this.reading || this.saving || !this.available()) return;
    if (this.ctx.store.mock) {
      if (!this.loaded) this.notes = [{ id: 'demo-reception', at: Date.now(), area: 'Exportação', text: 'Corrigida a exportação de relatórios filtrados.',
        account: '', sessionId: '', project: 'Demonstração', excluded: false }];
      this.loaded = true;
      this.renderNotes();
      return;
    }
    this.reading = true;
    setText(this.status, tr('Loading notes…'));
    try {
      const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(6_000) });
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json() as { notes: ReceptionNote[] };
      if (!Array.isArray(data.notes)) throw new Error('Invalid notes');
      this.notes = data.notes;
      this.loaded = true;
      setText(this.status, '');
      if (!this.selecting) this.renderNotes();
    } catch { setText(this.status, tr('Could not load the reception notes.')); }
    finally { this.reading = false; }
  }

  private async update(note: ReceptionNote, patch: Partial<Pick<ReceptionNote, 'area' | 'text' | 'day' | 'excluded'>>): Promise<void> {
    if (this.saving || this.reading || !this.available()) return;
    this.saving = true;
    try {
      let updated: ReceptionNote;
      if (this.ctx.store.mock) updated = { ...note, ...patch };
      else {
        const response = await fetch(`${endpoint}/${encodeURIComponent(note.id)}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch), signal: AbortSignal.timeout(6_000),
        });
        if (!response.ok) throw new Error(String(response.status));
        updated = await response.json() as ReceptionNote;
      }
      this.notes = this.notes.map(row => row.id === note.id ? updated : row);
      this.selecting = undefined;
      setText(this.status, tr('Note saved.'));
      this.renderNotes();
      this.focusReview();
    } catch { setText(this.status, tr('Could not save the note.')); }
    finally { this.saving = false; }
  }

  private dayNotes(): ReceptionNote[] {
    const day = this.date.value;
    return this.notes.filter(note => day && notebookDay(note) === day).sort((a, b) => a.at - b.at);
  }

  private focusReview(key = this.expanded): void {
    if (!this.el.open) return;
    const review = [...this.results.querySelectorAll<HTMLButtonElement>('[data-review]')].find(button => button.dataset.review === key);
    (review ?? this.date).focus({ preventScroll: true });
  }

  private noteControls(note: ReceptionNote, repeated: boolean): HTMLElement {
    if (this.selecting === note.id) {
      const area = h('input', { class: 'bb-field__input', attrs: { 'aria-label': tr('Area'), maxlength: '80' } });
      const text = h('textarea', { class: 'bb-field__input', attrs: { 'aria-label': tr('Work result'), maxlength: '600', rows: '3' } });
      area.value = note.area;
      text.value = note.text;
      return h('div', { class: 'ui-notebook-editor' }, h('label', { class: 'bb-field' }, area), h('label', { class: 'bb-field' }, text),
        h('div', { class: 'ui-notebook-actions' },
          action(tr('Save'), () => { if (area.value.trim() && text.value.trim()) void this.update(note, { area: area.value, text: text.value }); }, true),
          action(tr('Cancel'), () => { this.selecting = undefined; this.renderNotes(); this.focusReview(); })));
    }
    return h('div', { class: 'ui-notebook-source' },
      repeated ? h('time', { attrs: { datetime: new Date(note.at).toISOString() }, text: new Date(note.at).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' }) }) : null,
      action(tr('Edit note'), () => { this.selecting = note.id; this.renderNotes(); this.results.querySelector('textarea')?.focus(); }),
      action(tr('Move to tomorrow'), () => void this.update(note, { day: shiftNotebookDay(this.date.value, 1) })),
      action(note.excluded ? tr('Restore note') : tr('Exclude note'), () => void this.update(note, { excluded: !note.excluded })),
      note.account && note.sessionId ? action(tr('Open source chat'), () => {
        this.close(false);
        this.openSource(note);
      }) : null);
  }

  private renderNotes(): void {
    const day = this.date.value;
    const notes = this.dayNotes();
    const sections = notebookSections(notes.filter(note => !note.excluded));
    const excluded = this.showExcluded ? notebookSections(notes.filter(note => note.excluded)) : [];
    this.copy.disabled = !sections.length;
    const count = sections.reduce((total, section) => total + section.results.length, 0);
    setText(this.count, count === 1 ? tr('1 result in the summary') : tr('{0} results in the summary', [count]));
    const stamp = day ? new Date(day + 'T12:00:00').toLocaleDateString(getLocale(), { day: 'numeric', month: 'long' }) : '';
    const head = h('div', { class: 'ui-notebook-report-head' },
      h('p', { text: tr('Ready to copy') }), stamp ? h('h3', {}, h('time', { text: stamp, attrs: { datetime: day } })) : null);
    let panelIndex = 0;
    const renderSection = (section: typeof sections[number]) => h('section', { class: 'ui-notebook-section' },
      h('h4', { text: section.label }), h('ul', {}, ...section.results.map(result => {
        const key = result.notes[0]!.id;
        const opened = this.expanded === key;
        const controls = 'ui-notebook-review-' + (++panelIndex);
        const review = action(opened ? tr('Hide actions') : tr('Review note'), () => {
          this.expanded = opened ? undefined : key;
          this.selecting = undefined;
          this.renderNotes();
          this.focusReview(key);
        });
        review.classList.add('ui-notebook-review');
        review.dataset.review = key;
        review.setAttribute('aria-expanded', String(opened));
        review.setAttribute('aria-controls', controls);
        return h('li', { class: 'ui-notebook-note' },
          h('div', { class: 'ui-notebook-line' }, h('p', { text: result.text }), review),
          h('div', { attrs: { id: controls }, hidden: !opened, class: 'ui-notebook-revision' },
            ...(opened ? result.notes.map(note => this.noteControls(note, result.notes.length > 1)) : [])));
      })));
    this.brief.render(this.aim === 1, this.date.value === localNotebookDay(new Date()));
    this.results.replaceChildren(this.brief.el, head,
      sections.length ? h('div', { class: 'ui-notebook-report' }, ...sections.map(renderSection)) :
        h('p', { class: 'ui-notebook-empty', text: this.loaded ? tr('No notes for this day.') : tr('Loading notes…') }),
      ...(excluded.length ? [h('div', { class: 'ui-notebook-report ui-notebook-excluded' },
        h('h3', { text: tr('Excluded from the summary') }), ...excluded.map(renderSection))] : []));
  }

  private async copyDay(): Promise<void> {
    const text = formatNotebookDay(this.date.value, this.dayNotes());
    if (!text) return;
    try { await navigator.clipboard.writeText(text); setText(this.status, tr('Summary copied.')); }
    catch { setText(this.status, tr('Could not copy the summary.')); }
  }
}
