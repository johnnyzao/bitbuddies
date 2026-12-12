import { tr } from '../../../shared/i18n';
import type { Provider } from '../../../shared/types';
import { h, setText } from './dom';
import { calendarDayDiff, formatClock, formatDateTime } from './format';
import { renderMarkdown } from './markdown';
import { questionOverview } from './permission-questions';
import type { PlainEntry, ResultEntry, TerminalItem, ToolEntry } from './terminal-model';
import { diffLineKind, moreLabel, showToolInput, splitPreview, splitToolTitle } from './terminal-preview';
import { copyTextOf } from './termtools';
import { applyIcon, type IconRef } from './circuit-icons';
import { toolIconRef } from './tool-icons';
import { createChatEngineMark } from './usage-portrait';

const DOT = '0';
// The 0 of the 01 brand mark (6 × 8 px with a 2 × 4 px opening) marks responses. Tool calls show the
// approved 16 × 16 px activity icon of their family: animated while pending, blocked tone on error.
const ZERO_MARK = '<svg class="ui-zero-glyph" viewBox="1 4 6 8" width="6" height="8" shape-rendering="crispEdges" aria-hidden="true">'
  + '<path fill-rule="evenodd" d="M1 4h6v8H1V4Zm2 2v4h2V6H3Z" fill="currentColor"/></svg>';
// The 01 paths are the Bits rest pose from the effort selector, independent of the selected effort.
const THINKING_MARK = '<svg class="ui-think-glyph" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">'
  + '<path class="ui-think-corner" d="M0 2h3v1H1v2H0z" fill="currentColor"/><path class="ui-think-corner ui-think-corner--b" d="M13 13h2v-2h1v3h-3z" fill="currentColor"/>'
  + '<path d="M1 4h6v8H1V4Zm2 2v4h2V6H3Zm7-2h3v6h2v2H9v-2h2V6H9V5h1Z" fill="currentColor"/>'
  + '<rect class="ui-think-packet" width="2" height="2" fill="currentColor"/><rect class="ui-think-packet ui-think-packet--tail" width="1" height="1" fill="currentColor"/></svg>';
const PREVIEW_LINES = { prompt: 24, input: 10, result: 6 };

export function createThinkingMark(): HTMLElement {
  const mark = h('span', { class: 'ui-term__mark', attrs: { 'aria-hidden': 'true' } });
  mark.innerHTML = THINKING_MARK;
  return mark;
}

/** Fills `host` with the Bits glyph alone, as used by the status footer while an agent works. */
export function paintThinkingGlyph(host: HTMLElement): void {
  host.innerHTML = THINKING_MARK;
}

// Every live Bits glyph starts from the same document clock, so the footer and the transcript move in step.
export function syncThinkingPhase(el: HTMLElement): void {
  const now = Number(document.timeline?.currentTime ?? performance.now());
  el.style.setProperty('--think-carry-delay', -(now % 1400) + 'ms');
  el.style.setProperty('--think-lane-delay', -(now % 1800) + 'ms');
}

export type TranscriptCopy = (text: string, label: string) => HTMLElement;
export type TranscriptSpeaker = (entryId: string) => { name: string; provider?: Provider };

export function entryTimeTitle(at: number, now: number, seconds = true): string {
  if (!(at > 0) || !Number.isFinite(at)) return '';
  return calendarDayDiff(at, now) === 0 ? formatClock(at, seconds) : formatDateTime(at);
}

function setContent(node: HTMLElement, value: string, diff: boolean): void {
  if (!diff) {
    node.textContent = value;
    return;
  }
  const batch = document.createDocumentFragment();
  for (const text of value.split('\n')) {
    batch.append(h('span', { class: `ui-term__dl is-${diffLineKind(text)}`, text: text || ' ' }));
  }
  node.append(batch);
}

/** Owns transcript rows and their DOM-only state. It does not own scroll, search, or the stream. */
export class TranscriptRows {
  private readonly outputs = new WeakMap<HTMLElement, HTMLElement>();
  private readonly icons = new WeakMap<HTMLElement, IconRef>();
  private readonly disclosures = new WeakMap<Element, () => void>();

  constructor(private readonly copy: TranscriptCopy, private readonly speaker?: TranscriptSpeaker) {}

  showThinking(row: HTMLElement, active: boolean): void {
    row.toggleAttribute('data-thinking-live', active);
    if (active) syncThinkingPhase(row);
    const label = row.querySelector<HTMLElement>('.ui-term__think');
    if (label) setText(label, active ? tr('Thinking…') : tr('Thought'));
  }

  create(item: TerminalItem, now: number): HTMLElement {
    if (item.type === 'entry') return this.message(item.entry, now);
    if (item.type === 'orphan') {
      const el = this.frame('orphan', item.result.at, now, '', this.output(item.result));
      if (!el.title) el.title = tr("Result from an earlier tool");
      return el;
    }
    return this.tool(item.tool, item.result, now);
  }

  updateOutput(row: HTMLElement, result: ResultEntry): void {
    const output = this.outputs.get(row);
    if (!output) return;
    row.classList.remove('is-pending');
    row.classList.toggle('is-error', !!result.error);
    row.classList.toggle('is-ok', !result.error);
    const icon = this.icons.get(row);
    if (icon) applyIcon(row.firstElementChild as HTMLElement, icon, !!result.error);
    output.replaceChildren(this.output(result));
  }

  reveal(node: Element, row: Element): void {
    // Key the disclosure by the section it actually hides. Hits in the preview keep it collapsed.
    for (let section: Element | null = node; section && section !== row; section = section.parentElement) {
      this.disclosures.get(section)?.();
    }
  }

  private frame(kind: string, timestamp: number, now: number, glyph: string, content: Node, ...rest: Node[]): HTMLElement {
    const marker = glyph === DOT
      ? h('span', { class: 'ui-term__mark ui-term__dot', attrs: { 'aria-hidden': 'true' } })
      : h('span', { class: 'ui-term__mark', text: glyph, attrs: { 'aria-hidden': 'true' } });
    if (glyph === DOT) marker.innerHTML = ZERO_MARK;
    return h('div', { class: `ui-term__row ui-term__row--${kind}`, title: entryTimeTitle(timestamp, now) }, marker, content, ...rest);
  }

  private column(...content: Node[]): HTMLElement {
    return h('div', { class: 'ui-term__col' }, ...content);
  }

  private clip(value: string, maxLines: number, className: string, diff = false): HTMLElement {
    const layout = splitPreview(value, maxLines);
    const pre = h('div', { class: 'ui-term__pre' });
    const result = h('div', { class: className }, pre);
    if (!layout.collapsed) {
      setContent(pre, layout.text, diff);
      return result;
    }

    const tag = diff ? 'div' : 'span';
    const head = h(tag);
    const tail = h(tag, { hidden: true });
    const remaining = layout.text.slice(layout.headEnd);
    setContent(head, layout.text.slice(0, layout.headEnd), diff);
    setContent(tail, diff && remaining[0] === '\n' ? remaining.slice(1) : remaining, diff);
    const dots = layout.ellipsis ? h('span', { class: 'ui-term__dots', text: '…', attrs: { 'aria-hidden': 'true' } }) : null;
    pre.append(head);
    if (dots) pre.append(dots);
    pre.append(tail);

    const button = h('button', { type: 'button', class: 'ui-term__more' });
    const hint = tr("Show all ({0} {1})", [layout.total, layout.total === 1 ? tr("line") : tr("lines")]);
    const show = (expanded: boolean) => {
      button.textContent = expanded ? tr("collapse") : moreLabel(layout.hiddenLines);
      button.title = expanded ? tr("Collapse") : hint;
      if (dots) dots.hidden = expanded;
    };
    this.bindDisclosure(button, tail, show);
    result.append(button);
    return result;
  }

  private bindDisclosure(button: HTMLButtonElement, section: HTMLElement, onChange?: (expanded: boolean) => void): void {
    const apply = (expanded: boolean) => {
      section.hidden = !expanded;
      button.setAttribute('aria-expanded', String(expanded));
      onChange?.(expanded);
    };
    apply(false);
    button.addEventListener('click', () => apply(section.hasAttribute('hidden')));
    this.disclosures.set(section, () => { if (section.hasAttribute('hidden')) apply(true); });
  }

  private detail(label: string, text: string, buttonClass: string, detailClass: string): HTMLElement {
    const control = h('button', { type: 'button', class: buttonClass, text: label });
    const body = h('div', { class: detailClass, text });
    this.bindDisclosure(control, body);
    return h('div', { class: 'ui-term__exp' }, control, body);
  }

  private output(entry: ResultEntry): HTMLElement {
    const body = h('div', { class: 'ui-term__out' });
    const hasOutput = entry.text.trimEnd().length > 0;
    const labelled = { 'data-chrome': '' };
    body.append(hasOutput
      ? this.clip(entry.text, PREVIEW_LINES.result, 'ui-term__res-text')
      : h('span', { class: 'ui-term__empty', attrs: labelled, text: entry.error ? tr("(error with no message)") : tr("(no output)") }));
    if (entry.truncated) body.append(h('span', { class: 'ui-term__cut', attrs: labelled, text: tr("(result truncated)") }));
    const elbow = h('span', { class: 'ui-term__elbow', text: '⎿', attrs: { 'aria-hidden': 'true' } });
    const container = h('div', { class: entry.error ? 'ui-term__result is-error' : 'ui-term__result' }, elbow, body);
    if (hasOutput) container.append(this.copy(copyTextOf(entry), tr("result")));
    return container;
  }

  private tool(entry: ToolEntry, result: ResultEntry | undefined, now: number): HTMLElement {
    const questions = entry.tool === 'AskUserQuestion' ? entry.questions : undefined;
    const heading = splitToolTitle(entry.title);
    const title = h('div', { class: 'ui-term__title' }, h('strong', { text: questions?.length ? tr("Agent's questions") : heading.name }));
    if (heading.args) title.append(heading.args);
    const call = h('div', { class: 'ui-term__call' }, title);
    const hasInput = showToolInput(entry);
    if (questions?.length) {
      call.append(h('div', { class: 'ui-ask' }, questionOverview(questions)));
    } else if (hasInput && entry.input) {
      const { inputKind } = entry;
      const kind = inputKind === 'diff' || inputKind === 'command' || inputKind === 'json' ? inputKind : 'text';
      const input = this.clip(entry.input, PREVIEW_LINES.input, `ui-term__in ui-term__in--${kind}`, kind === 'diff');
      if (kind === 'command') input.prepend(h('span', { class: 'ui-term__dollar', text: '$', attrs: { 'aria-hidden': 'true' } }));
      call.append(input);
    }
    const label = entry.inputKind === 'command' || entry.tool === 'Bash' ? tr("command") : hasInput ? tr("tool input") : tr("tool");
    if (!questions?.length) call.append(this.copy(copyTextOf(entry), label));
    const slot = h('div', { class: 'ui-term__slot' });
    const row = this.frame('tool', entry.at, now, '', this.column(call, slot));
    const icon = toolIconRef(entry.tool, entry.inputKind);
    const mark = row.firstElementChild as HTMLElement;
    mark.classList.add('ui-term__tool-icon');
    applyIcon(mark, icon);
    this.icons.set(row, icon);
    this.outputs.set(row, slot);
    if (result) this.updateOutput(row, result);
    else row.classList.add('is-pending');
    return row;
  }

  private message(entry: PlainEntry, now: number): HTMLElement {
    const column = this.column();
    const frame = (glyph: string, ...rest: Node[]) => this.frame(entry.kind, entry.at, now, glyph, column, ...rest);
    if (this.speaker && (entry.kind === 'user' || entry.kind === 'assistant')) {
      const speaker = entry.kind === 'assistant' ? this.speaker(entry.id) : undefined;
      column.append(h('div', { class: 'ui-term__speaker', attrs: { 'data-chrome': '' } },
        h('strong', { text: speaker?.name ?? tr('You') }), speaker?.provider ? createChatEngineMark(speaker.provider) : null,
        h('span', { text: entryTimeTitle(entry.at, now, false) })));
    }
    if (entry.kind === 'user') {
      column.append(this.clip(entry.text, PREVIEW_LINES.prompt, 'ui-term__user-text'));
      return frame('>', this.copy(copyTextOf(entry), tr("prompt")));
    }
    if (entry.kind === 'assistant') {
      const body = renderMarkdown(entry.text);
      if (this.speaker) column.append(h('div', { class: 'ui-md' }, body));
      else {
        column.classList.add('ui-md');
        column.append(body);
      }
      return frame(DOT, this.copy(copyTextOf(entry), tr("response")));
    }
    if (entry.kind === 'thinking') {
      const label = tr('Thought');
      const explanation = entry.text?.trim();
      column.append(explanation
        ? this.detail(label, explanation, 'ui-term__think', 'ui-term__think-text')
        : h('span', { class: 'ui-term__think', text: label, attrs: { 'data-chrome': '' } }));
      const row = frame('');
      row.firstElementChild!.innerHTML = THINKING_MARK;
      return row;
    }
    column.append(h('span', { class: 'ui-term__sys-text', text: entry.text }));
    const info = entry.detail?.trim();
    if (info) column.append(this.detail(tr("details"), info, 'ui-term__sys-more', 'ui-term__sys-detail'));
    const row = frame('※');
    if (entry.level === 'error' || entry.level === 'warn') row.classList.add(`is-${entry.level}`);
    return row;
  }
}
