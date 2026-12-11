const ACCOUNT_START = new Set([':', '/', '\\']);
const PROVIDER_END = new Set(['-', '_', '.']);
function isCodexAt(id: string, start: number): boolean {
  const firstLetter = id[start] === '.' ? start + 1 : start;
  const end = firstLetter + 'codex'.length;
  if (id.slice(firstLetter, end).toLowerCase() !== 'codex') return false;
  const next = id[end];
  return next === undefined || PROVIDER_END.has(next) || next === '~';
}

export function isArchivedCodexProfile(id: string): boolean {
  for (let position = 0; position < id.length; position++) {
    if (position === 0 || ACCOUNT_START.has(id[position - 1])) {
      if (isCodexAt(id, position)) return true;
    }
  }
  return false;
}
