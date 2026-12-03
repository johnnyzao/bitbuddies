const roomKey = 'bitbuddies.rooms.order';
const sessionKey = 'bitbuddies.tabs.order';

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
  catch { return null; }
}

function persist(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* The browser may not allow persistent preferences. */ }
}

const identifiers = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

function sessionLists(): Map<string, string[]> {
  const raw = read(sessionKey);
  const result = new Map<string, string[]>();
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [room, value] of Object.entries(raw)) if (Array.isArray(value)) result.set(room, identifiers(value));
  }
  return result;
}

/** Place all matching items into the slot of their most recent occurrence in the preference. */
function restore<T>(items: readonly T[], keyOf: (item: T) => string, remembered: readonly string[]): T[] {
  if (remembered.length === 0) return [...items];
  const positions = new Map<string, number>();
  const buckets = Array.from({ length: remembered.length + 1 }, (): T[] => []);
  remembered.forEach((key, index) => positions.set(key, index));
  for (const item of items) buckets[positions.get(keyOf(item)) ?? remembered.length].push(item);
  return buckets.flat();
}

export function reorderDock<T>(
  items: readonly T[], keyOf: (item: T) => string, source: string, target: string, after: boolean,
): T[] | undefined {
  if (source === target) return;
  const picked = items.find(item => keyOf(item) === source);
  if (picked === undefined || !items.some(item => keyOf(item) === target)) return;
  const result: T[] = [];
  let inserted = false;
  for (const item of items) {
    const key = keyOf(item);
    if (key === source) continue;
    const insert = !inserted && key === target;
    if (insert && !after) result.push(picked);
    result.push(item);
    if (insert && after) result.push(picked);
    if (insert) inserted = true;
  }
  return result;
}

export function orderRooms<T>(items: readonly T[], idOf: (item: T) => string): T[] {
  return restore(items, idOf, identifiers(read(roomKey)));
}

export function moveRoom(shown: readonly string[], from: string, to: string, after: boolean): boolean {
  const result = reorderDock(shown, key => key, from, to, after);
  if (!result) return false;
  const shownKeys = new Set(result);
  const absent = identifiers(read(roomKey)).filter(key => !shownKeys.has(key));
  persist(roomKey, [...result, ...absent].slice(0, 100));
  return true;
}

export function orderAgents<T>(room: string, items: readonly T[], sessionOf: (item: T) => string): T[] {
  return restore(items, sessionOf, sessionLists().get(room) ?? []);
}

export function moveAgent<T>(
  room: string, items: readonly T[], idOf: (item: T) => string, sessionOf: (item: T) => string,
  from: string, to: string, after: boolean,
): boolean {
  const result = reorderDock(items, idOf, from, to, after);
  if (!result) return false;
  const sessions = sessionLists();
  sessions.delete(room);
  sessions.set(room, result.map(sessionOf));
  persist(sessionKey, Object.fromEntries([...sessions].slice(-50)));
  return true;
}
