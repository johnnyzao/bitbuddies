import type { MdBlock, MdListItem } from './markdown';

type Heading = Extract<MdBlock, { type: 'heading' }>;
type Table = Extract<MdBlock, { type: 'table' }>;
type Match = Omit<MdListItem, 'depth'> & { indent: number };
type Line = {
  raw: string;
  blank: boolean;
  heading?: Heading;
  fence?: { delimiter: string; language: string; indent: number };
  closes?: string;
  quote?: string;
  rule?: boolean;
  item?: Match;
  cells?: string[];
};

const space = /\s/;
const startsNumberedList = (marker: string) => marker === '1.' || marker === '1)';

function scanCells(raw: string): string[] | undefined {
  const line = raw.trim();
  const cells: string[] = [];
  let segment = '';
  let separators = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === '\\' && (line[index + 1] === '\\' || line[index + 1] === '|')) {
      segment += line[++index] === '|' ? '|' : '\\\\';
    } else if (char === '|') {
      if (index !== 0) cells.push(segment.trim());
      segment = '';
      separators++;
    } else segment += char;
  }
  if (!separators) return;
  if (segment) cells.push(segment.trim());
  return cells;
}

function scan(raw: string): Line {
  const line: Line = { raw, blank: raw.trim().length === 0 };
  if (line.blank) return line;
  const short = /^ {0,3}(?! )/.exec(raw);
  if (short) {
    const indent = short[0].length;
    const text = raw.slice(indent);
    const run = text[0] === '`' || text[0] === '~' ? text.match(/^(`+|~+)/)?.[0] : undefined;
    if (run && run.length >= 3) {
      const after = text.slice(run.length);
      line.fence = { delimiter: run, language: after.trimStart().split(/[\s`]/, 1)[0], indent };
      if (after.trim().length === 0) line.closes = run;
    }
    const title = text.match(/^#{1,6}/)?.[0];
    if (title && (text.length === title.length || space.test(text[title.length]))) {
      const heading = text.slice(title.length).trimEnd().trimStart().replace(/\s+#+$/, '');
      line.heading = { type: 'heading', level: title.length, text: heading };
    }
    if (text.startsWith('>')) {
      const rest = text.slice(1);
      // The parser consumes at most one space of quote padding.
      line.quote = space.test(rest[0] ?? '') ? rest.slice(1) : rest;
    }
    if ('*-_'.includes(text[0])) {
      const core = text.replace(/\s/g, '');
      line.rule = core.length >= 3 && Array.from(core).every(char => char === text[0]);
    }
  }
  const item = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(raw);
  if (item) {
    const ordered = item[2].charCodeAt(0) >= 48 && item[2].charCodeAt(0) <= 57;
    const indent = Array.from(item[1]).reduce((width, char) => width + (char === '\t' ? 4 : 1), 0);
    line.item = { indent, marker: item[2], ordered, text: item[3] };
  }
  if (raw.includes('|')) line.cells = scanCells(raw);
  return line;
}

function tableHeader(row: Line, divider: Line | undefined): Table['columns'] | undefined {
  if (!row.cells || !divider) return;
  const markers = divider.cells ?? [divider.raw.trim()];
  if (!markers.length || markers.length !== row.cells.length) return;
  const columns: Table['columns'] = [];
  for (const [index, marker] of markers.entries()) {
    if (!/^:?-+:?$/.test(marker)) return;
    const ends = marker.endsWith(':');
    const align = !ends ? 'left' : marker.startsWith(':') ? 'center' : 'right';
    columns.push({ heading: row.cells[index], align });
  }
  return columns;
}

function interrupts(row: Line, next?: Line): boolean {
  if (row.fence || row.heading || row.quote !== undefined || row.rule) return true;
  if (row.item && (!row.item.ordered || startsNumberedList(row.item.marker))) return true;
  return tableHeader(row, next) !== undefined;
}

class ReadingCursor {
  private at = 0;

  constructor(private readonly rows: readonly Line[]) {}

  private peek(): Line | undefined { return this.rows[this.at]; }
  private advance(): void { this.at++; }

  read(): MdBlock[] {
    const blocks: MdBlock[] = [];
    for (let row = this.peek(); row; row = this.peek()) {
      this.advance();
      if (row.blank) continue;
      if (row.fence) blocks.push(this.code(row.fence));
      else if (row.heading) blocks.push(row.heading);
      else if (row.rule) blocks.push({ type: 'rule' });
      else {
        const columns = tableHeader(row, this.peek());
        if (columns) blocks.push(this.table(columns));
        else if (row.quote !== undefined) blocks.push(this.quote(row.quote));
        else if (row.item) blocks.push(this.list(row.item));
        else blocks.push(this.paragraph(row.raw));
      }
    }
    return blocks;
  }

  private code(fence: NonNullable<Line['fence']>): MdBlock {
    const content: string[] = [];
    for (let row = this.peek(); row; row = this.peek()) {
      this.advance();
      if (row.closes?.startsWith(fence.delimiter)) break;
      let cut = 0;
      while (cut < fence.indent && row.raw[cut] === ' ') cut++;
      content.push(row.raw.slice(cut));
    }
    return { type: 'code', lang: fence.language, text: content.join('\n') };
  }

  private table(columns: Table['columns']): Table {
    this.advance();
    const rows: string[][] = [];
    while (true) {
      const row = this.peek();
      if (!row?.cells?.length || row.cells.length > columns.length || interrupts(row, this.rows[this.at + 1])) break;
      rows.push(row.cells);
      this.advance();
    }
    return { type: 'table', columns, rows };
  }

  private quote(initial: string): MdBlock {
    const text = [initial];
    let quote: string | undefined;
    while ((quote = this.peek()?.quote) !== undefined) {
      text.push(quote);
      this.advance();
    }
    return { type: 'quote', text: text.join('\n') };
  }

  private list(initial: Match): MdBlock {
    const items: MdListItem[] = [];
    const nesting: number[] = [];
    const compatible = (entry: Match) => entry.ordered === initial.ordered || entry.indent > nesting[0];
    const append = ({ indent, ...entry }: Match) => {
      while (nesting.length > 0 && nesting[nesting.length - 1] > indent) nesting.pop();
      if (!nesting.length || indent > nesting[nesting.length - 1]) nesting.push(indent);
      items.push({ ...entry, depth: Math.min(5, nesting.length - 1) });
    };
    append(initial);
    for (let row = this.peek(); row; row = this.peek()) {
      if (row.item && compatible(row.item)) append(row.item);
      else if (row.blank) {
        let next = this.at + 1;
        while (this.rows[next]?.blank) next++;
        const entry = this.rows[next]?.item;
        if (!entry || !compatible(entry)) break;
        this.at = next;
        continue;
      } else if (!row.fence && /^\s{2,}\S/.test(row.raw)) items[items.length - 1].text += '\n' + row.raw.trim();
      else break;
      this.advance();
    }
    return { type: 'list', ordered: initial.ordered, items };
  }

  private paragraph(first: string): MdBlock {
    const words = [first];
    for (let row = this.peek(); row && !row.blank && !interrupts(row, this.rows[this.at + 1]); row = this.peek()) {
      words.push(row.raw);
      this.advance();
    }
    return { type: 'paragraph', text: words.join('\n') };
  }
}

export function tokenizeBlocks(src: string): MdBlock[] {
  return new ReadingCursor(src.split(/\r\n?|\n/).map(scan)).read();
}
