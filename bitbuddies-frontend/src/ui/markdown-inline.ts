import type { MdInline } from './markdown';

type LinkCheck = (input: string) => string | undefined;
type Lexeme = { token: MdInline; end: number };
type Lexer = (source: string, start: number, validUrl: LinkCheck) => Lexeme | undefined;

const space = /\s/;
const word = /[\p{L}\p{N}]/u;
const escapes = /[!-/:-@[-`{-~]/;
const atBoundary = /[\p{L}\p{N}_/@]/u;
const destination = /\s*(?:<([^<>\r\n]+)>|((?:[^\s()]|\([^\s()]*\))+))(?:\s+"[^"\r\n]*")?\s*\)/y;
const autoLink = /<(https?:\/\/[^\s<>]+)>/iy;
const nakedLink = /https?:\/\/[^\s<>"`]+/iy;

function range(src: string, start: number, mark: string): number {
  let at = start;
  while (src[at] === mark) at++;
  return at;
}

function slash(source: string, start: number): Lexeme | undefined {
  const next = source[start + 1];
  if (!next || !escapes.test(next)) return;
  return { token: { type: 'text', text: next }, end: start + 2 };
}

function code(source: string, start: number): Lexeme {
  const begin = range(source, start, '`');
  const size = begin - start;
  for (let closing = source.indexOf('`', begin); closing >= 0; closing = source.indexOf('`', closing)) {
    const after = range(source, closing, '`');
    if (after - closing === size) {
      let text = source.slice(begin, closing).split('\n').join(' ');
      if (text.length > 2 && text[0] === ' ' && text[text.length - 1] === ' ' && text.trim()) text = text.slice(1, -1);
      return { token: { type: 'code', text }, end: after };
    }
    closing = after;
  }
  return { token: { type: 'text', text: source.slice(start, begin) }, end: begin };
}

function bracket(source: string, start: number): Lexeme | undefined {
  const close = source.indexOf(']', start + 1);
  if (close <= start + 1 || source[close + 1] !== '(') return;
  destination.lastIndex = close + 2;
  const match = destination.exec(source);
  if (!match) return;
  return { token: { type: 'link', text: source.slice(start + 1, close), href: match[1] ?? match[2] }, end: destination.lastIndex };
}

function trimUrl(match: string): string {
  let open = 0;
  let end = match.length;
  for (let at = 0; at < end; at++) {
    if (match[at] === '(') open++;
    else if (match[at] === ')') {
      if (open === 0) end = at;
      else open--;
    }
  }
  while (end && '.,!?;:'.includes(match[end - 1])) end--;
  return match.slice(0, end);
}

function rawLink(source: string, start: number, valid: LinkCheck): Lexeme | undefined {
  const inBrackets = source[start] === '<';
  if (!inBrackets && atBoundary.test(source[start - 1] ?? '')) return;
  const rule = inBrackets ? autoLink : nakedLink;
  rule.lastIndex = start;
  const match = rule.exec(source);
  if (!match) return;
  const address = inBrackets ? match[1] : trimUrl(match[0]);
  if (!address || !valid(address)) return;
  return {
    token: { type: 'link', text: address, href: address },
    end: start + (inBrackets ? match[0].length : address.length),
  };
}

function inlineClosing(source: string, start: number, mark: string): number {
  for (let at = start; at < source.length; at++) {
    const c = source[at];
    if (c === '\\') at++;
    else if (c === '`') {
      const endCode = source.indexOf('`', at + 1);
      if (endCode < 0) return -1;
      at = endCode;
    } else if (c === mark) {
      if (source[at + 1] === mark) at++;
      else if (!space.test(source[at - 1] ?? ' ') && (mark === '*' || !word.test(source[at + 1] ?? ''))) return at;
    }
  }
  return -1;
}

function emphasis(source: string, start: number, valid: LinkCheck): Lexeme | undefined {
  const mark = source[start];
  const size = source[start + 1] === mark ? 2 : 1;
  const canOpen = !space.test(source[start + size] ?? ' ') && (mark === '*' || !word.test(source[start - 1] ?? ''));
  const earliest = start + size;
  const weak = size === 1;
  const closer = !canOpen ? -1
    : weak ? inlineClosing(source, earliest, mark)
    : source.indexOf(mark + mark, earliest);
  const canClose = closer > earliest && !space.test(source[closer - 1])
    && (mark === '*' || !word.test(source[closer + size] ?? ''));
  if (canClose) {
    return {
      token: { type: weak ? 'em' : 'strong', children: scanInline(source.slice(earliest, closer), valid) },
      end: closer + size,
    };
  }
  return weak ? undefined : { token: { type: 'text', text: mark + mark }, end: earliest };
}

const matchers = new Map<string, Lexer>([
  ['\\', slash], ['`', code], ['[', bracket], ['<', rawLink], ['H', rawLink], ['h', rawLink],
  ['*', emphasis], ['_', emphasis],
]);

/** Tokenize known inline constructs without interpreting raw HTML or resolving local file paths. */
export function scanInline(source: string, validUrl: LinkCheck): MdInline[] {
  const result: MdInline[] = [];
  let scan = 0;
  let plainStart = 0;
  const push = (token: MdInline) => {
    if (token.type === 'text') {
      const last = result[result.length - 1];
      if (!token.text) return;
      if (last?.type === 'text') {
        last.text += token.text;
        return;
      }
    }
    result.push(token);
  };
  while (scan < source.length) {
    const lexeme = matchers.get(source[scan])?.(source, scan, validUrl);
    if (!lexeme) { scan++; continue; }
    push({ type: 'text', text: source.slice(plainStart, scan) });
    push(lexeme.token);
    scan = plainStart = lexeme.end;
  }
  push({ type: 'text', text: source.slice(plainStart) });
  return result;
}
