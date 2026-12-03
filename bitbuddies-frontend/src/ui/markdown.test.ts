import { describe, expect, it } from 'vitest';
import { conversationFileLink } from './codex-workspace';
import { tokenizeBlocks, tokenizeInline, webLink, type MdBlock } from './markdown';

describe('tokenizeBlocks', () => {
  it('separates paragraphs by blank line and preserves line breaks within them', () => {
    expect(tokenizeBlocks('First line\nsecond line\n\nAnother paragraph')).toEqual<MdBlock[]>([
      { type: 'paragraph', text: 'First line\nsecond line' },
      { type: 'paragraph', text: 'Another paragraph' },
    ]);
  });

  it('recognizes code blocks with language, without interpreting markdown inside', () => {
    const src = 'See:\n\n```ts\nconst a = **b**;\n# not a heading\n```\nend';
    expect(tokenizeBlocks(src)).toEqual<MdBlock[]>([
      { type: 'paragraph', text: 'See:' },
      { type: 'code', lang: 'ts', text: 'const a = **b**;\n# not a heading' },
      { type: 'paragraph', text: 'end' },
    ]);
  });

  it('code block without closing goes to the end (severe response)', () => {
    expect(tokenizeBlocks('```\nline 1\nline 2')).toEqual<MdBlock[]>([{ type: 'code', lang: '', text: 'line 1\nline 2' }]);
  });

  it('closes only with the same fence (```not closes ~~~)', () => {
    expect(tokenizeBlocks('~~~\na\n```\nb\n~~~')).toEqual<MdBlock[]>([{ type: 'code', lang: '', text: 'a\n```\nb' }]);
  });

  it('1 to 6 levels (and # no space is not title)', () => {
    expect(tokenizeBlocks('# One\n### Three ###\n#hashtag')).toEqual<MdBlock[]>([
      { type: 'heading', level: 1, text: 'One' },
      { type: 'heading', level: 3, text: 'Three' },
      { type: 'paragraph', text: '#hashtag' },
    ]);
  });

  it('lists with marker, numbered and nested', () => {
    const blocks = tokenizeBlocks('Files:\n- a.ts\n  - b.ts\n- c.ts\n\n1. one\n2. two');
    expect(blocks).toEqual<MdBlock[]>([
      { type: 'paragraph', text: 'Files:' },
      {
        type: 'list',
        ordered: false,
        items: [
          { depth: 0, marker: '-', ordered: false, text: 'a.ts' },
          { depth: 1, marker: '-', ordered: false, text: 'b.ts' },
          { depth: 0, marker: '-', ordered: false, text: 'c.ts' },
        ],
      },
      {
        type: 'list',
        ordered: true,
        items: [
          { depth: 0, marker: '1.', ordered: true, text: 'one' },
          { depth: 0, marker: '2.', ordered: true, text: 'two' },
        ],
      },
    ]);
  });

  it('drop down list (blank lines between items) remains the same list; back down line continues item', () => {
    const blocks = tokenizeBlocks('- one\n\n- two\n  continuation\n\nend');
    expect(blocks[0]).toEqual({
      type: 'list',
      ordered: false,
      items: [
        { depth: 0, marker: '-', ordered: false, text: 'one' },
        { depth: 0, marker: '-', ordered: false, text: 'two\ncontinuation' },
      ],
    });
    expect(blocks[1]).toEqual({ type: 'paragraph', text: 'end' });
  });

  it('number in the middle of a paragraph does not turn list (only " 1." interrupts)', () => {
    expect(tokenizeBlocks('In\n2024. it happened')).toEqual<MdBlock[]>([{ type: 'paragraph', text: 'In\n2024. it happened' }]);
  });

  it('quote and horizontal line', () => {
    expect(tokenizeBlocks('> hint\n> continues\n\n---\n\ntext')).toEqual<MdBlock[]>([
      { type: 'quote', text: 'hint\ncontinues' },
      { type: 'rule' },
      { type: 'paragraph', text: 'text' },
    ]);
  });

  it('separates headers, alignments and rows from table', () => {
    const table = '| File | Lines |\n|---|---:|\n| a.ts | 10 |';
    expect(tokenizeBlocks(`Summary:\n${table}\n\nend`)).toEqual<MdBlock[]>([
      { type: 'paragraph', text: 'Summary:' },
      {
        type: 'table',
        columns: [{ heading: 'File', align: 'left' }, { heading: 'Lines', align: 'right' }],
        rows: [['a.ts', '10']],
      },
      { type: 'paragraph', text: 'end' },
    ]);
  });

  it('reads barless tables on the tips and preserves escaped bars on the cells', () => {
    const source = 'Expression | Result\n:---: | ---\n\\| | **or**\n`a \\| b` | text';
    expect(tokenizeBlocks(source)).toEqual<MdBlock[]>([{
      type: 'table',
      columns: [{ heading: 'Expression', align: 'center' }, { heading: 'Result', align: 'left' }],
      rows: [['|', '**or**'], ['`a | b`', 'text']],
    }]);
  });

  it('accepts empty cells and short lines without absorbing the next block', () => {
    expect(tokenizeBlocks('| A | B | C |\n|---|---|---|\n| | x | |\n| y |\n> x | y')).toEqual<MdBlock[]>([
      {
        type: 'table',
        columns: ['A', 'B', 'C'].map(heading => ({ heading, align: 'left' })),
        rows: [['', 'x', ''], ['y']],
      },
      { type: 'quote', text: 'x | y' },
    ]);
  });

  it('preserves the text when the separator or a row has more columns', () => {
    const invalid = '| A | B |\n|---|---|---|';
    expect(tokenizeBlocks(invalid)).toEqual<MdBlock[]>([{ type: 'paragraph', text: invalid }]);
    expect(tokenizeBlocks('| A |\n|---|\n| x | y |').at(-1)).toEqual({ type: 'paragraph', text: '| x | y |' });
  });

  it('dropbar in a paragraph does not turn table', () => {
    expect(tokenizeBlocks('use a | b to filter')).toEqual<MdBlock[]>([{ type: 'paragraph', text: 'use a | b to filter' }]);
  });

  it('normaliza \\r\\n', () => {
    const paragraphs = ['first\ncontinued', 'second'];
    const windowsText = paragraphs.join('\n\n').replaceAll('\n', '\r\n');
    const expected: MdBlock[] = paragraphs.map(text => ({ type: 'paragraph', text }));
    expect(tokenizeBlocks(windowsText)).toEqual(expected);
  });
});

describe('tokenizeInline', () => {
  it('plain text turns a single snippet', () => {
    expect(tokenizeInline('hello world')).toEqual([{ type: 'text', text: 'hello world' }]);
  });

  it('Inline code (without interpreting what\'s inside)', () => {
    expect(tokenizeInline('run `npm **test**` now')).toEqual([
      { type: 'text', text: 'run ' },
      { type: 'code', text: 'npm **test**' },
      { type: 'text', text: ' now' },
    ]);
  });

  it('code with double crases may contain crisis', () => {
    expect(tokenizeInline('``a ` b``')).toEqual([{ type: 'code', text: 'a ` b' }]);
  });

  it('unpaired crash stays as text', () => {
    expect(tokenizeInline('a lone `')).toEqual([{ type: 'text', text: 'a lone `' }]);
  });

  it('supports bold and italics, including nested emphasis', () => {
    expect(tokenizeInline('**bold** and *light*')).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'bold' }] },
      { type: 'text', text: ' and ' },
      { type: 'em', children: [{ type: 'text', text: 'light' }] },
    ]);
    expect(tokenizeInline('**a *b* c**')).toEqual([
      {
        type: 'strong',
        children: [{ type: 'text', text: 'a ' }, { type: 'em', children: [{ type: 'text', text: 'b' }] }, { type: 'text', text: ' c' }],
      },
    ]);
  });

  it('asterisk with space (account) and underlined within word do not format', () => {
    expect(tokenizeInline('2 * 3 * 4')).toEqual([{ type: 'text', text: '2 * 3 * 4' }]);
    expect(tokenizeInline('snake_case_name')).toEqual([{ type: 'text', text: 'snake_case_name' }]);
    expect(tokenizeInline('_emphasis_')).toEqual([{ type: 'em', children: [{ type: 'text', text: 'emphasis' }] }]);
  });

  it('links saw text with the address apart', () => {
    expect(tokenizeInline('see [the doc](https://exemplo.com/x "title") here')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'link', text: 'the doc', href: 'https://exemplo.com/x' },
      { type: 'text', text: ' here' },
    ]);
    expect(tokenizeInline('[no link] and [x](with space)')).toEqual([{ type: 'text', text: '[no link] and [x](with space)' }]);
  });

  it('recognizes web addresses written directly and between angular signals', () => {
    expect(tokenizeInline('See (https://example.test/a_(b)), <http://localhost:3000> and `https://example.test`.')).toEqual([
      { type: 'text', text: 'See (' },
      { type: 'link', text: 'https://example.test/a_(b)', href: 'https://example.test/a_(b)' },
      { type: 'text', text: '), ' },
      { type: 'link', text: 'http://localhost:3000', href: 'http://localhost:3000' },
      { type: 'text', text: ' and ' },
      { type: 'code', text: 'https://example.test' },
      { type: 'text', text: '.' },
    ]);
    expect(webLink('https://user@example.test')).toBeUndefined();
    expect(webLink('javascript:alert(1)')).toBeUndefined();
  });

  it.each([
    '/C:/Projects/demo/src/main.ts:12:2',
    'C:\\Projects\\demo\\src\\main.ts#L12-L14',
    'file:///C:/Projects/demo/relat%C3%B3rio%20final.pdf',
    '.runtime/previews/prova/index.html',
    'src/résumé(v2).rs',
    'Dockerfile',
  ])('keeps the original destination of the local quote %s', path => {
    expect(tokenizeInline(`[File](${path})`)).toEqual([{ type: 'link', text: 'File', href: path }]);
    expect(conversationFileLink('tab', 'msg', path)).toBe(
      `/api/bitbuddies/codex/tab/files/msg/${encodeURIComponent(path)}/view`,
    );
  });

  it.each(['https://example.test/a.txt', '//example.test/a.txt', 'javascript:example.txt', 'src/%00.txt'])(
    'rejects %s as local file',
    path => expect(conversationFileLink('tab', 'msg', path)).toBeUndefined(),
  );

  it('inverted bar exhausts', () => {
    expect(tokenizeInline('\\*not\\* italic')).toEqual([{ type: 'text', text: '*not* italic' }]);
  });

  it('Transcript HTML is text only (who mounts uses textContent )', () => {
    expect(tokenizeInline('<img src=x onerror=alert(1)>')).toEqual([{ type: 'text', text: '<img src=x onerror=alert(1)>' }]);
  });
});
