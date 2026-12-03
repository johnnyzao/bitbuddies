const ACCOUNT_START = new Set([':', '/', '\\']);
const PROVIDER_END = new Set(['-', '_', '.']);
const NUMBER = /^[0-9]+$/;
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;

function providerBoundary(id: string, start: number, tool: 'codex' | 'claude', allowAlias: boolean): number | null {
  const firstLetter = id[start] === '.' ? start + 1 : start;
  const end = firstLetter + tool.length;
  if (id.slice(firstLetter, end).toLowerCase() !== tool) return null;
  const next = id[end];
  return next === undefined || PROVIDER_END.has(next) || (allowAlias && next === '~') ? end : null;
}

export function isArchivedCodexProfile(id: string): boolean {
  for (let position = 0; position < id.length; position++) {
    if (position === 0 || ACCOUNT_START.has(id[position - 1])) {
      if (providerBoundary(id, position, 'codex', true) !== null) return true;
    }
  }
  return false;
}

export function abbreviatedProfile(id: string): string | undefined {
  // Archive namespaces can contain colons; the last separator in the first
  // line delimits the local portion. Windows drive prefixes follow this rule.
  const firstLineEnd = id.search(/[\n\r\u2028\u2029]/);
  const separator = id.lastIndexOf(':', firstLineEnd < 0 ? id.length : firstLineEnd);
  const tail = id.slice(separator + 1);
  const suffix = tail.lastIndexOf('~');
  const profile = suffix >= 0 && NUMBER.test(tail.slice(suffix + 1)) ? tail.slice(0, suffix) : tail;
  const end = providerBoundary(profile, 0, 'claude', false) ?? providerBoundary(profile, 0, 'codex', false) ?? 0;
  for (const point of profile.slice(end)) {
    if (LETTER_OR_NUMBER.test(point)) return point.toUpperCase();
  }
  return undefined;
}
