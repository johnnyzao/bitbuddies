import type { TerminalEntry, TerminalInit } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { attachSegmentedMotion } from './component-motion';
import { copyText, h, setHidden, setText, setTitle } from './dom';
import { ICONS } from './icons';
import { entryKey, isTechnicalRow, TerminalLog, type TerminalItem } from './terminal-model';
import { createThinkingMark, entryTimeTitle, syncThinkingPhase, TranscriptRows, type TranscriptCopy, type TranscriptSpeaker } from './terminal-rows';
import { finalAnswerKeys, itemVisible, TERMINAL_FILTERS, type TerminalFilter } from './termtools';
import { TranscriptSearch } from './transcript-search';

export const TERMINAL_DOM_LIMIT = 1500;
const followingThreshold = 32;
/** Something shown at a moment of the conversation without being one of its messages. */
export interface TranscriptCard {
  el: HTMLElement;
  at: number;
}

const withoutFinals: ReadonlySet<string> = new Set();

function technicalGroup(node: Element | null | undefined): HTMLDetailsElement | undefined {
  return node instanceof HTMLDetailsElement && node.classList.contains('ui-term__work') ? node : undefined;
}

function groupIcon(glyph: string): HTMLElement {
  const icon = h('span', { attrs: { 'aria-hidden': 'true' } });
  icon.innerHTML = glyph;
  return icon;
}

export class TranscriptViewport {
  readonly el: HTMLElement;
  readonly tools: HTMLElement;
  readonly search: TranscriptSearch;
  readonly scroll: HTMLElement;
  private readonly note = h('p', { class: 'ui-term__note', text: tr("Earlier conversation not loaded"), hidden: true });
  private readonly list = h('div', { class: 'ui-term__list' });
  private readonly empty = h('p', { class: 'ui-term__placeholder' });
  private readonly jump = h('button', { type: 'button', class: 'ui-term__new', hidden: true });
  private readonly jumpLabel = h('span');
  private readonly rows = new Map<string, HTMLElement>();
  private readonly log = new TerminalLog();
  private readonly renderer: TranscriptRows;
  private readonly filters: Map<TerminalFilter, HTMLButtonElement>;
  private readonly syncFilterMotion: () => void;
  private filter: TerminalFilter = 'all';
  private visibleCount = 0;
  private unread = 0;
  private following = true;
  private loaded = false;
  private truncated = false;
  private archived = false;
  private failed = false;
  private allowThinking = false;
  private thinkingRow?: HTMLElement;
  private readonly thinkingLabel = h('span');
  private readonly liveThinking = h('div', { class: 'ui-term__row ui-chat__live-thinking', role: 'status', hidden: true },
    createThinkingMark(), this.thinkingLabel);
  private question?: { form: HTMLElement; toolId?: string };
  private questionRow?: HTMLElement;
  private readonly tail = h('div', { class: 'ui-term__cards' });
  private cards: readonly TranscriptCard[] = [];
  private readonly cardRows = new WeakMap<HTMLElement, HTMLElement>();
  latest = 0;

  *dialogue(): IterableIterator<TerminalEntry> {
    for (const item of this.log.values()) {
      if (item.type === 'entry' && (item.entry.kind === 'user' || item.entry.kind === 'assistant')) yield item.entry;
    }
  }

  constructor(
    alert: HTMLElement,
    private readonly time: () => number,
    private readonly onRead: () => void,
    announce: (message: string) => void,
    private readonly speaker?: TranscriptSpeaker,
  ) {
    this.scroll = h('div', {
      class: 'ui-term__scroll', tabIndex: 0, attrs: { 'aria-label': tr("Session conversation") },
    }, this.note, this.list, this.tail, this.empty, speaker ? this.liveThinking : null);
    this.renderer = new TranscriptRows(createCopier(announce), speaker);
    this.search = new TranscriptSearch(() => this.rows.values(),
      () => this.scroll.getBoundingClientRect().top,
      (mark, row, scroll) => this.reveal(mark, row, scroll), () => this.focus());
    this.filters = new Map(TERMINAL_FILTERS.map(([key, text, title], index) => {
      const button = h('button', {
        class: 'ui-seg__opt', role: 'radio', type: 'button', text, title,
        on: {
          click: () => this.setFilter(key),
          keydown: (event: KeyboardEvent) => this.filterKey(event, index),
        },
      });
      return [key, button];
    }));
    const group = h('div', {
      class: 'ui-seg ui-term__filter', role: 'radiogroup', attrs: { 'aria-label': tr("Filter the conversation") },
    }, ...this.filters.values());
    this.tools = h('div', { class: 'ui-term__tools' }, group, this.search.el);
    this.syncFilterMotion = attachSegmentedMotion(group);
    this.paintFilters();
    this.jump.innerHTML = ICONS.arrowDown;
    this.jump.append(this.jumpLabel);
    this.jump.addEventListener('click', () => this.toBottom());
    this.el = h('div', { class: 'ui-term__body' }, alert, this.scroll, this.jump);
    this.scroll.addEventListener('scroll', () => this.updateReadingPosition(), { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
      if (this.following) this.toBottom();
    }).observe(this.scroll);
  }

  begin(archived: boolean): void {
    this.presentQuestion();
    this.archived = archived;
    this.allowThinking = false;
    this.syncThinking();
    this.failed = this.loaded = this.truncated = false;
    this.latest = this.unread = 0;
    this.following = true;
    this.removeRows();
    this.search.replaceRows();
    this.paint();
  }

  snapshot(frame: TerminalInit): void {
    const anchor = this.following ? undefined : this.anchor();
    this.loaded = true;
    this.truncated = frame.truncated;
    this.unread = 0;
    this.removeRows();
    this.insert(frame.entries);
    this.mountQuestion();
    this.mountCards();
    this.search.replaceRows();
    const row = anchor && this.rows.get(anchor.key);
    if (row && anchor) this.scroll.scrollTop += this.rowTop(this.readingRow(row)) - anchor.offset;
    else this.toBottom();
    this.paint();
  }

  append(entries: TerminalEntry[]): void {
    const { removed, touched, added, attached } = this.insert(entries);
    for (const row of this.mountQuestion()) if (row.isConnected) touched.add(row);
    this.mountCards();
    this.search.changed(removed, touched);
    if (this.following) this.toBottom();
    else this.unread += added + attached;
    this.paint();
  }

  setFailure(failed: boolean): void {
    this.failed = failed;
    this.syncThinking();
    this.paint();
  }

  setLiveThinking(working: boolean, agent?: string): void {
    if (this.speaker && agent) setText(this.thinkingLabel, tr('{0} is thinking…', [agent]));
    if (working === this.allowThinking) return;
    this.allowThinking = working;
    this.syncThinking();
    if (this.speaker) this.paint();
  }

  presentQuestion(form?: HTMLElement, toolId?: string): void {
    if (this.question?.form === form && this.question?.toolId === toolId) return;
    if (this.question && this.question.form !== form) this.question.form.remove();
    this.question = form ? { form, toolId } : undefined;
    this.search.changed([], this.mountQuestion());
    this.syncThinking();
    if (this.speaker) this.paint();
    if (this.following) this.toBottom();
  }

  /** Each card closes the turn in which it appeared. */
  presentCards(cards: readonly TranscriptCard[]): void {
    this.cards = cards;
    if (this.mountCards() && this.following) this.toBottom();
  }

  /** Moves a card only when its place changes: a card can hold a page, and moving it loads it again. */
  private mountCards(): boolean {
    if (!this.cards.length) return false;
    let moved = false;
    const prompts = [...this.log.values()].flatMap(item => item.type === 'entry' && item.entry.kind === 'user' ? [{ key: item.key, at: item.entry.at }] : []);
    for (const { el, at } of this.cards) {
      const next = prompts.find(prompt => prompt.at > at);
      const row = next && this.rows.get(next.key);
      if (row ? el.parentElement === this.list && this.cardRows.get(el) === row : el.parentElement === this.tail) continue;
      if (row) {
        row.before(el);
        this.cardRows.set(el, row);
      } else this.tail.append(el);
      moved = true;
    }
    return moved;
  }

  private mountQuestion(): HTMLElement[] {
    const request = this.question;
    const row = request?.toolId ? this.rows.get(entryKey({ kind: 'tool', id: request.toolId })) : undefined;
    const slot = row?.classList.contains('is-pending') ? row.querySelector('.ui-term__slot') : undefined;
    const inline = slot ? row : undefined;
    const changed: HTMLElement[] = [];
    if (inline !== this.questionRow) {
      if (this.questionRow) {
        this.questionRow.removeAttribute('data-answering');
        changed.push(this.questionRow);
      }
      this.questionRow = inline;
      if (inline) {
        inline.setAttribute('data-answering', '');
        changed.push(inline);
      }
    }
    if (request) {
      // The form can arrive before the transcript call, but never covers a recorded result.
      if (row && !slot) request.form.remove();
      else if (request.form.parentElement !== (slot ? slot.parentElement : this.scroll)) {
        if (slot) {
          const group = technicalGroup(row?.parentElement);
          if (group) group.open = true;
          slot.before(request.form);
        } else this.scroll.append(request.form);
      }
    }
    return changed;
  }

  private syncThinking(): void {
    if (this.speaker) {
      const active = this.allowThinking && !this.archived && !this.question;
      const changed = this.liveThinking.hidden === active;
      setHidden(this.liveThinking, !active);
      this.liveThinking.toggleAttribute('data-thinking-live', active);
      if (changed && active) syncThinkingPhase(this.liveThinking);
      if (changed && this.following) this.toBottom();
      return;
    }
    const key = this.allowThinking && !this.archived && !this.failed ? this.log.thinkingTail() : undefined;
    const row = key ? this.rows.get(key) : undefined;
    if (row === this.thinkingRow) return;
    const previousGroup = technicalGroup(this.thinkingRow?.parentElement);
    const group = technicalGroup(row?.parentElement);
    if (this.thinkingRow) this.renderer.showThinking(this.thinkingRow, false);
    this.thinkingRow = row;
    if (row) this.renderer.showThinking(row, true);
    if (previousGroup && previousGroup !== group) this.paintTechnicalGroup(previousGroup);
    if (group) this.paintTechnicalGroup(group);
  }

  focus(): void {
    this.scroll.focus({ preventScroll: true });
  }

  replyBody(id: string): HTMLElement | null | undefined {
    return this.rows.get(entryKey({ kind: 'assistant', id }))?.querySelector<HTMLElement>('.ui-md');
  }

  private removeRows(): void {
    this.thinkingRow = undefined;
    this.log.reset();
    this.rows.clear();
    this.visibleCount = 0;
    this.list.replaceChildren();
  }

  private insert(entries: readonly TerminalEntry[]) {
    for (const entry of entries) if (entry.at > this.latest) this.latest = entry.at;
    const batch = this.log.push(entries);
    const trimmed = new Set(this.log.trim(TERMINAL_DOM_LIMIT));
    const removed: HTMLElement[] = [];
    const groups = new Set<HTMLDetailsElement>();
    const top = !this.following && trimmed.size > 0 ? this.scroll.scrollHeight : undefined;
    for (const key of trimmed) {
      const row = this.rows.get(key);
      if (!row) continue;
      if (!row.classList.contains('is-filtered')) this.visibleCount--;
      removed.push(row);
      const group = technicalGroup(row.parentElement);
      row.remove();
      if (group && group.childElementCount === 1) group.remove();
      else if (group) groups.add(group);
      this.rows.delete(key);
    }
    if (top !== undefined) this.scroll.scrollTop += this.scroll.scrollHeight - top;

    const touched = new Set<HTMLElement>();
    for (const { toolKey, result } of batch.attached) {
      const row = this.rows.get(toolKey);
      if (!row) continue;
      this.renderer.updateOutput(row, result);
      touched.add(row);
    }
    const fragment = this.list.ownerDocument.createDocumentFragment();
    const now = this.time();
    let added = 0;
    for (const item of batch.added) {
      if (trimmed.has(item.key)) continue;
      const row = this.renderer.create(item, now);
      row.dataset.key = item.key;
      if (this.filter !== 'prompts') {
        const show = itemVisible(item, this.filter, withoutFinals);
        row.classList.toggle('is-filtered', !show);
        if (show) this.visibleCount++;
      }
      this.rows.set(item.key, row);
      const group = this.appendRow(fragment, row, item);
      if (group) groups.add(group);
      touched.add(row);
      added++;
    }
    this.list.append(fragment);
    for (const group of groups) this.paintTechnicalGroup(group);
    if (this.filter === 'prompts' && (added || trimmed.size)) this.applyFilter();
    this.syncThinking();
    return { removed, touched, added, attached: batch.attached.length };
  }

  private appendRow(fragment: DocumentFragment, row: HTMLElement, item: TerminalItem): HTMLDetailsElement | undefined {
    if (!this.speaker || !isTechnicalRow(item)) {
      fragment.append(row);
      return;
    }
    let group = technicalGroup(fragment.lastElementChild ?? this.list.lastElementChild);
    if (!group) {
      const at = item.type === 'tool' ? item.tool.at : item.type === 'orphan' ? item.result.at : item.entry.at;
      group = h('details', { class: 'ui-term__work' },
        h('summary', { class: 'ui-term__work-summary' }, groupIcon(ICONS.terminal),
          h('span', { class: 'ui-term__work-label' }),
          h('span', { text: entryTimeTitle(at, this.time(), false) }), groupIcon(ICONS.chevronDown)));
      fragment.append(group);
    }
    group.append(row);
    return group;
  }

  private paintTechnicalGroup(group: HTMLDetailsElement): void {
    const tools = group.querySelectorAll(':scope > .ui-term__row--tool').length;
    const thinking = group.querySelector(':scope > [data-thinking-live]');
    const label = tools === 1 ? tr('1 tool used') : tools > 1 ? tr('{0} tools used', [tools]) : tr('Technical activity');
    setText(group.querySelector('.ui-term__work-label')!, thinking ? tr('Thinking…') : label);
  }

  private readingRow(row: HTMLElement): Element {
    const group = technicalGroup(row.parentElement);
    return group && !group.open ? group.firstElementChild! : row;
  }

  private rowTop(row: Element): number {
    return row.getBoundingClientRect().top - this.scroll.getBoundingClientRect().top;
  }

  private anchor() {
    for (const [key, row] of this.rows) {
      if (row.classList.contains('is-filtered')) continue;
      const reading = this.readingRow(row);
      const offset = this.rowTop(reading);
      if (offset + reading.getBoundingClientRect().height > 0) return { key, offset };
    }
  }

  private filterKey(event: KeyboardEvent, index: number): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    const count = TERMINAL_FILTERS.length;
    const [key] = TERMINAL_FILTERS[(index + direction + count) % count];
    this.setFilter(key);
    this.filters.get(key)?.focus();
  }

  private setFilter(filter: TerminalFilter): void {
    if (this.filter === filter) return;
    this.filter = filter;
    this.applyFilter();
    this.paintFilters();
    this.search.filterChanged();
    if (this.following) this.toBottom();
    this.paint();
  }

  private paintFilters(): void {
    for (const [key, button] of this.filters) {
      button.tabIndex = key === this.filter ? 0 : -1;
      button.setAttribute('aria-checked', String(key === this.filter));
    }
    this.syncFilterMotion();
  }

  private applyFilter(): void {
    const finals = this.filter === 'prompts' ? finalAnswerKeys(this.log.values()) : withoutFinals;
    this.visibleCount = 0;
    for (const item of this.log.values()) {
      if (itemVisible(item, this.filter, finals)) {
        this.visibleCount++;
        this.rows.get(item.key)?.classList.remove('is-filtered');
      } else this.rows.get(item.key)?.classList.add('is-filtered');
    }
  }

  private reveal(mark: HTMLElement, row: HTMLElement, scroll: boolean): void {
    const group = technicalGroup(row.parentElement);
    if (group) group.open = true;
    this.renderer.reveal(mark, row);
    if (!scroll) return;
    const frame = this.scroll.getBoundingClientRect();
    const hit = mark.getBoundingClientRect();
    if (hit.top < frame.top + 8 || hit.bottom > frame.bottom - 8) {
      this.scroll.scrollTop += (hit.top + hit.bottom - frame.top - frame.bottom) / 2;
    }
    this.updateReadingPosition();
  }

  private toBottom(): void {
    this.following = true;
    this.unread = 0;
    this.scroll.scrollTop = this.scroll.scrollHeight;
    this.paintJump();
  }

  private updateReadingPosition(): void {
    const { scrollHeight, scrollTop, clientHeight } = this.scroll;
    this.following = scrollTop + clientHeight + followingThreshold >= scrollHeight;
    if (this.following) this.unread = 0;
    this.paintJump();
    this.onRead();
  }

  private paintJump(): void {
    setHidden(this.jump, this.following || this.visibleCount === 0);
    setText(this.jumpLabel, this.unread ? tr("New messages") : tr("Jump to the end"));
  }

  private paint(): void {
    setHidden(this.note, !this.loaded || !this.truncated);
    setHidden(this.empty, this.failed || this.visibleCount > 0 || !this.liveThinking.hidden || !!this.question);
    if (!this.visibleCount) {
      const message = this.rows.size ? tr("Nothing to show with this filter.")
        : !this.loaded ? tr("Opening the terminal…")
        : this.archived ? tr("No messages in this session.") : tr("No messages in this session yet.");
      setText(this.empty, message);
    }
    this.paintJump();
    this.onRead();
  }
}

function createCopier(announce: (message: string) => void): TranscriptCopy {
  return (value, purpose) => {
    const title = tr("Copy {0}", [purpose]);
    const symbol = h('span', { class: 'ui-term__copy-icon', attrs: { 'aria-hidden': 'true' } });
    const text = h('span', { class: 'ui-term__copy-done' });
    const button = h('button', { class: 'ui-term__copy', type: 'button', attrs: { 'aria-label': title } }, symbol, text);
    let timer: ReturnType<typeof setTimeout>;
    let click = 0;
    const paint = (copied?: boolean) => {
      button.classList.toggle('is-done', copied === true);
      button.classList.toggle('is-fail', copied === false);
      symbol.innerHTML = copied === true ? ICONS.check : ICONS.copy;
      setText(text, copied === false ? tr("Couldn't copy") : tr("Copied"));
      setTitle(button, copied === undefined ? title : text.textContent ?? '');
    };
    paint();
    button.addEventListener('click', async event => {
      event.stopPropagation();
      const request = ++click;
      const copied = await copyText(value);
      if (request !== click) return;
      clearTimeout(timer);
      paint(copied);
      announce(copied ? tr("Copied.") : tr("Couldn't copy."));
      timer = setTimeout(paint, 1_500);
    });
    return button;
  };
}
