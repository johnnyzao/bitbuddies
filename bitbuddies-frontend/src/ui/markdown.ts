import { tr } from '../../../shared/i18n';
import { isLoopbackHostname, onHost, ownerAccess } from '../net/access';
import { openPreviewTab, registeredPreviewLink } from '../net/preview-client';
import { h } from './dom';
import { tokenizeBlocks } from './markdown-blocks';
import { scanInline } from './markdown-inline';
export { tokenizeBlocks } from './markdown-blocks';

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'link'; text: string; href: string };

export interface MdListItem {
  /** Nesting level (0 = first level). */
  depth: number;
  /** Original marker: "-", "*", "+" or "1.", "2")"... */
  marker: string;
  ordered: boolean;
  text: string;
}

interface MdTableColumn {
  heading: string;
  align: 'left' | 'center' | 'right';
}

export type MdBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'code'; lang: string; text: string }
  | { type: 'list'; ordered: boolean; items: MdListItem[] }
  | { type: 'quote'; text: string }
  | { type: 'table'; columns: MdTableColumn[]; rows: string[][] }
  | { type: 'rule' };

type LocalLink = (path: string) => string | undefined;

export function tokenizeInline(source: string): MdInline[] {
  return scanInline(source, webLink);
}

export function webLink(href: string): string | undefined {
  if (!/^https?:\/\//i.test(href) || /[\u0000-\u0020\u007f\\]/.test(href)) return;
  try {
    const url = new URL(href);
    if (!url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }
}

/** Render plain text and approved links by construction. The transcript never becomes HTML. */
class TranscriptMarkup {
  constructor(private readonly privateLink?: LocalLink) {}

  block(node: MdBlock): HTMLElement {
    const css = (part: string) => 'ui-md__' + part;
    switch (node.type) {
      case 'rule': return h('hr', { class: css('rule') });
      case 'heading':
        return h('p', { class: css('h') + ' ' + css('h' + Math.min(node.level, 3)) }, this.words(node.text));
      case 'paragraph':
        return h('p', { class: css('p') }, this.words(node.text));
      case 'quote':
        return h('blockquote', { class: css('quote') }, this.words(node.text));
      case 'code':
        return h('div', { class: css('block') },
          node.lang ? h('span', { class: css('lang'), text: node.lang }) : null,
          h('pre', { class: css('pre'), text: node.text }));
      case 'list':
        return this.list(node);
      case 'table':
        return this.table(node);
    }
  }

  private words(source: string): DocumentFragment {
    const fragment = document.createDocumentFragment();
    for (const token of tokenizeInline(source)) fragment.append(this.inline(token));
    return fragment;
  }

  private inline(node: MdInline): Node {
    switch (node.type) {
      case 'text': return document.createTextNode(node.text);
      case 'strong':
      case 'em': {
        const element = h(node.type);
        for (const child of node.children) element.append(this.inline(child));
        return element;
      }
      case 'code': return h('code', { class: 'ui-md__code', text: node.text });
      case 'link': {
        const { href: original, text } = node;
        const web = webLink(original);
        const url = web ? new URL(web) : undefined;
        if (url && !onHost() && isLoopbackHostname(url.hostname)) return this.officeLink(url, text || original);
        const href = web ?? this.privateLink?.(original);
        const description = { class: 'ui-md__link', text: text || original, title: original };
        return href ? h('a', { ...description, attrs: { href, target: '_blank', rel: 'noopener noreferrer' } })
          : h('span', description);
      }
    }
  }

  private officeLink(url: URL, text: string): HTMLElement {
    const unavailable = tr('This address only opens on the office computer unless it is registered as a preview.');
    const status = h('span', { role: 'status' });
    let opening = false;
    const button = h('button', { type: 'button', class: 'ui-md__link', text, title: url.href,
      on: { click: async () => {
        if (opening) return;
        if (!ownerAccess()) {
          status.textContent = ' ' + unavailable;
          return;
        }
        opening = true;
        status.textContent = '';
        try {
          if (!await openPreviewTab(() => registeredPreviewLink(url))) status.textContent = ' ' + unavailable;
        } catch {
          status.textContent = ' ' + tr('The page did not open');
        } finally {
          opening = false;
        }
      } },
    });
    return h('span', {}, button, status);
  }

  private list(node: Extract<MdBlock, { type: 'list' }>): HTMLElement {
    const bullets = ['\u2022', '\u25e6', '\u25aa', '\u25ab'];
    const list = h(node.ordered ? 'ol' : 'ul', { class: 'ui-md__list' });
    for (const item of node.items) {
      const symbol = item.ordered ? item.marker : bullets[item.depth % bullets.length];
      const accent = h('span', { class: 'ui-md__mark', text: symbol, attrs: { 'aria-hidden': 'true' } });
      const content = h('span', { class: 'ui-md__item' }, this.words(item.text));
      const row = h('li', { class: 'ui-md__li' }, accent, content);
      row.style.setProperty('--d', String(item.depth));
      list.append(row);
    }
    return list;
  }

  private table(node: Extract<MdBlock, { type: 'table' }>): HTMLElement {
    const line = (values?: string[]) => {
      const row = h('tr');
      for (const [index, { heading, align }] of node.columns.entries()) {
        const cell = values
          ? h('td', {}, this.words(values[index] ?? ''))
          : h('th', { attrs: { scope: 'col' } }, this.words(heading));
        cell.style.textAlign = align;
        row.append(cell);
      }
      return row;
    };
    const heading = h('thead', {}, line());
    const body = h('tbody');
    for (const row of node.rows) body.append(line(row));
    return h('div', { class: 'ui-md__table-wrap' },
      h('table', { class: 'ui-md__table' }, heading, body));
  }
}

export function renderMarkdown(source: string, localLink?: LocalLink): DocumentFragment {
  const renderer = new TranscriptMarkup(localLink);
  const target = document.createDocumentFragment();
  for (const block of tokenizeBlocks(source)) target.append(renderer.block(block));
  return target;
}
