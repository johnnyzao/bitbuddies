type Region = ')' | "'" | '"' | '`';

/** Advance over quoted text or a parenthesized region without interpreting its contents. */
function regionEnd(source: string, start: number, closing: Region): number {
  const stack: Region[] = [closing];
  let cursor = start + 1;
  while (cursor < source.length) {
    const active = stack[stack.length - 1];
    const char = source[cursor++];
    if (char === active) {
      stack.pop();
      if (!stack.length) break;
    } else if (active !== "'") {
      if (char === '\\') cursor += Number(cursor < source.length);
      else if (char === '$' && source[cursor] === '(') {
        cursor++;
        stack.push(')');
      } else if (active === ')') {
        if (char === '(') stack.push(')');
        else if (char === "'" || char === '"' || char === '`') stack.push(char);
      } else if (active === '"' && char === '`') stack.push('`');
    }
  }
  return cursor;
}

const whitespace = /\s/;

/** Read display arguments, removing outer quotes and escapes but never expanding shell syntax. */
export function shellWords(source: string): string[] {
  const words: string[] = [];
  let token: string | undefined;
  for (let cursor = 0; cursor < source.length;) {
    const char = source[cursor++];
    if (whitespace.test(char)) {
      if (token !== undefined) words.push(token);
      token = undefined;
      continue;
    }

    let part = char;
    if (char === "'" || char === '"') {
      if (char === "'") {
        const end = source.indexOf(char, cursor);
        part = source.slice(cursor, end < 0 ? undefined : end);
        cursor = end < 0 ? source.length : end + 1;
      } else {
        part = '';
        while (cursor < source.length && source[cursor] !== '"') {
          const unit = source[cursor++];
          if (unit === '\\' && cursor < source.length && '"\\$`'.includes(source[cursor])) part += source[cursor++];
          else if ((unit === '$' && source[cursor] === '(') || unit === '`') {
            const end = unit === '$' ? regionEnd(source, cursor, ')') : regionEnd(source, cursor - 1, '`');
            part += source.slice(cursor - 1, end);
            cursor = end;
          } else part += unit;
        }
        if (source[cursor] === '"') cursor++;
      }
    } else if (char === '\\' && cursor < source.length) {
      part = source[cursor++];
    } else if ((char === '$' && source[cursor] === '(') || char === '`') {
      const end = char === '$' ? regionEnd(source, cursor, ')') : regionEnd(source, cursor - 1, '`');
      part = source.slice(cursor - 1, end);
      cursor = end;
    }
    token = (token ?? '') + part;
  }
  if (token !== undefined) words.push(token);
  return words;
}

/** Separate commands at top-level shell operators. Redirects stay with their command. */
export function splitShell(source: string): string[] {
  const commands: string[] = [];
  let start = 0;
  const append = (end: number) => {
    const command = source.slice(start, end).trim();
    if (command) commands.push(command);
  };

  for (let offset = 0; offset < source.length;) {
    const char = source[offset];
    if (char === '\\') { offset += 2; continue; }
    if (char === '(' || char === "'" || char === '"' || char === '`') {
      offset = regionEnd(source, offset, char === '(' ? ')' : char);
      continue;
    }
    const previous = source[offset - 1];
    const next = source[offset + 1];
    const redirect = (char === '&' && (previous === '>' || previous === '<' || next === '>')) || (char === '|' && previous === '>');
    if ((char === '&' || char === '|' || char === ';') && !redirect) {
      append(offset);
      start = offset + ((char === '|' && next === '&') || (char !== ';' && next === char) ? 2 : 1);
      offset = start;
    } else offset++;
  }
  append(source.length);
  return commands;
}
