import { tr } from '../../../shared/i18n';
import { h, iconButton, setText, setTitle } from './dom';
import { ICONS } from './icons';
import { clearHits, foldQuery, highlightHits, searchCounter, stepMatch } from './termtools';

type Hit = { row: HTMLElement; mark: HTMLElement; index: number };

export class TranscriptSearch {
  readonly button: HTMLButtonElement;
  readonly el: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly position = h('span', { class: 'ui-term__count', attrs: { 'aria-live': 'polite' } });
  private readonly matches = new Map<HTMLElement, HTMLElement[]>();
  private selected?: Hit;
  private query = '';
  private debounce?: ReturnType<typeof setTimeout>;
  private active = false;

  constructor(
    private readonly rows: () => Iterable<HTMLElement>,
    private readonly top: () => number,
    private readonly reveal: (mark: HTMLElement, row: HTMLElement, scroll: boolean) => void,
    private readonly dismissFocus: () => void,
  ) {
    const apple = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    this.button = iconButton(ICONS.search, tr("Search the conversation ({0})", [apple ? '⌘F' : 'Ctrl+F']), () => {
      if (this.active) this.hide(true);
      else this.show();
    }, 'ui-icon-btn--sm ui-term__find');
    this.button.setAttribute('aria-expanded', 'false');
    this.input = h('input', {
      class: 'ui-term__search-input', type: 'text',
      attrs: {
        placeholder: tr("Search the conversation"), 'aria-label': tr("Search the conversation"),
        autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search',
      },
    });
    this.input.addEventListener('input', () => {
      this.cancelDebounce();
      this.debounce = setTimeout(() => this.replaceQuery(true), 120);
    });
    const symbol = h('span', { class: 'ui-term__search-icon', attrs: { 'aria-hidden': 'true' } });
    symbol.innerHTML = ICONS.search;
    const buttons = [
      iconButton(ICONS.chevronUp, tr("Previous result (Shift+Enter)"), () => this.advance(-1), 'ui-icon-btn--sm ui-term__step'),
      iconButton(ICONS.chevronDown, tr("Next result (Enter)"), () => this.advance(1), 'ui-icon-btn--sm ui-term__step'),
      iconButton(ICONS.close, tr("Close search (Esc)"), () => this.hide(true), 'ui-icon-btn--sm ui-term__step'),
    ];
    this.el = h('div', { class: 'ui-term__search bb-field', role: 'search', hidden: true }, symbol, this.input, this.position, ...buttons);
    this.input.addEventListener('keydown', event => {
      if (event.key === 'Enter') this.advance(event.shiftKey ? -1 : 1);
      else if (event.key === 'Escape') {
        event.stopPropagation();
        this.hide(true);
      } else return;
      event.preventDefault();
    });
  }

  get isOpen(): boolean {
    return this.active;
  }

  show(): void {
    const opening = !this.active;
    this.setOpen(true);
    this.input.focus();
    this.input.select();
    if (opening) this.replaceQuery(true);
  }

  hide(focus: boolean): void {
    this.setOpen(false);
    this.replaceQuery(false);
    if (focus) this.dismissFocus();
  }

  replaceRows(): void {
    this.unselect();
    this.matches.clear();
    if (this.query) for (const row of this.rows()) this.index(row);
    this.paintPosition();
  }

  changed(gone: Iterable<HTMLElement>, touched: Iterable<HTMLElement>): void {
    for (const row of gone) this.matches.delete(row);
    if (!this.query) return;
    const previous = this.selected;
    for (const row of touched) this.index(row);
    this.keep(previous);
    this.paintPosition();
  }

  filterChanged(): void {
    if (!this.query) return;
    this.keep(this.selected);
    this.paintPosition();
  }

  advance(direction: 1 | -1): void {
    if (!this.active) {
      this.show();
      return;
    }
    if (this.debounce !== undefined) this.replaceQuery(true);
    const hits = Array.from(this.visible());
    if (!hits.length) return;
    this.select(hits[stepMatch(this.ordinal(hits), hits.length, direction)], true);
    this.paintPosition(hits);
  }

  private cancelDebounce(): void {
    if (this.debounce !== undefined) clearTimeout(this.debounce);
    this.debounce = undefined;
  }

  private setOpen(open: boolean): void {
    this.active = open;
    this.el.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    this.button.classList.toggle('is-on', open);
  }

  private replaceQuery(scroll: boolean): void {
    this.cancelDebounce();
    this.unselect();
    for (const marks of this.matches.values()) clearHits(marks);
    this.matches.clear();
    this.query = this.active ? foldQuery(this.input.value) : '';
    if (this.query) for (const row of this.rows()) this.index(row);
    const hits = Array.from(this.visible());
    if (scroll && hits.length) {
      const top = this.top();
      const firstInView = hits.find(hit => hit.row.getBoundingClientRect().bottom >= top &&
        hit.mark.getBoundingClientRect().bottom >= top);
      this.select(firstInView ?? hits[0], true);
    }
    this.paintPosition(hits);
  }

  private index(row: HTMLElement): void {
    const old = this.matches.get(row);
    if (old) clearHits(old);
    const next = highlightHits(row, this.query);
    if (next.length !== 0) this.matches.set(row, next);
    else this.matches.delete(row);
  }

  private *visible(): Generator<Hit> {
    for (const row of this.rows()) {
      if (row.classList.contains('is-filtered')) continue;
      const marks = this.matches.get(row);
      if (!marks) continue;
      for (let index = 0; index < marks.length; index++) yield { row, mark: marks[index], index };
    }
  }

  private keep(previous: Hit | undefined): void {
    if (!previous) return;
    const marks = this.matches.get(previous.row);
    if (!marks?.length || previous.row.classList.contains('is-filtered')) this.unselect();
    else {
      const index = Math.min(previous.index, marks.length - 1);
      this.select({ row: previous.row, index, mark: marks[index] }, false);
    }
  }

  private unselect(): void {
    this.selected?.mark.classList.remove('is-current');
    this.selected = undefined;
  }

  private select(hit: Hit, scroll: boolean): void {
    this.unselect();
    this.selected = hit;
    hit.mark.classList.add('is-current');
    this.reveal(hit.mark, hit.row, scroll);
  }

  private ordinal(hits: readonly Hit[]): number {
    return this.selected ? hits.findIndex(hit => hit.mark === this.selected?.mark) : -1;
  }

  private paintPosition(hits: readonly Hit[] = Array.from(this.visible())): void {
    const { length } = hits;
    setText(this.position, this.query ? searchCounter(this.ordinal(hits), length) : '');
    setTitle(this.position, !this.query ? '' : length === 0 ? tr("No results") : length + ' ' + (length === 1 ? tr("result") : tr("results")));
    this.el.classList.toggle('is-miss', Boolean(this.query) && length === 0);
  }
}
