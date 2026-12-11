// Interface Preferences, persisted in localStorage ('bitbuddies:prefs').
// Pure: storage is injected (testable in node).
import { DEFAULT_SOUND_SETTINGS, sanitizeSoundSettings, type SoundSettings } from '../audio/scheduler';
import type { DaylightMode, WorldOptions } from '../world/api';
import { DEFAULT_WORLD_OPTIONS } from '../world/api';

export const PREFS_KEY = 'bitbuddies:prefs';

export interface UiPrefs {
  showNames: boolean;
  bubbles: WorldOptions['bubbles'];
  liveliness: WorldOptions['liveliness'];
  /** dia/noite cycle: automatic (local time), always day or always night. */
  daylight: DaylightMode;
  theme: NonNullable<WorldOptions['theme']>;
  /** Synthesized sounds (general switch; off by default). */
  sound: boolean;
  /** Master volume and categories of sounds. */
  sounds: SoundSettings;
  /** Browser notification for alerts with hidden tab. */
  browserNotifications: boolean;
  chatSuggestions: boolean;
  workTransferTokens: number;
  sidebarOpen: boolean;
  feedOpen: boolean;
  /** Hidden accounts in the sidebar (AccountInfo .id). */
  hiddenAccounts: string[];
}

export const DEFAULT_PREFS: UiPrefs = {
  showNames: DEFAULT_WORLD_OPTIONS.showNames,
  bubbles: DEFAULT_WORLD_OPTIONS.bubbles,
  liveliness: DEFAULT_WORLD_OPTIONS.liveliness,
  daylight: 'auto',
  theme: 'auto',
  sound: false,
  sounds: DEFAULT_SOUND_SETTINGS,
  browserNotifications: false,
  chatSuggestions: false,
  workTransferTokens: 5_000_000,
  sidebarOpen: true,
  feedOpen: true,
  hiddenAccounts: [],
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function connectOfficePreferences(
  storage: StorageLike | null,
  applyWorld: (options: Partial<WorldOptions>) => void,
  invalidate: () => void,
  visit = false,
) {
  let snapshot = loadPrefs(storage);
  if (visit) snapshot.hiddenAccounts = [];
  const apply = () => applyWorld(worldOptionsFrom(snapshot));
  return {
    read: () => snapshot,
    start: apply,
    syncChatSuggestions() {
      if (!storage || visit) return;
      const { chatSuggestions } = loadPrefs(storage);
      if (snapshot.chatSuggestions === chatSuggestions) return;
      snapshot = { ...snapshot, chatSuggestions };
      invalidate();
    },
    change(patch: Partial<UiPrefs>) {
      snapshot = { ...snapshot, ...patch };
      if (!visit) savePrefs(storage, snapshot);
      apply();
      invalidate();
    },
  };
}

type OptionDecoders = { [K in keyof UiPrefs]: (value: unknown) => UiPrefs[K] | undefined };
const toggle = (input: unknown) => typeof input === 'boolean' ? input : undefined;
export const MAX_WORK_TRANSFER_TOKENS = 100_000_000;
export function workTransferTokens(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isInteger(input) && input >= 1 && input <= MAX_WORK_TRANSFER_TOKENS ? input : undefined;
}
function choice<T extends string>(...options: T[]): (input: unknown) => T | undefined {
  return input => options.find(option => option === input);
}

const decode: OptionDecoders = {
  showNames: toggle,
  bubbles: choice('all', 'important', 'none'),
  liveliness: choice('calm', 'normal', 'lively'),
  daylight: choice('auto', 'day', 'night'),
  theme: choice('auto', 'none', 'christmas', 'halloween'),
  sound: toggle,
  sounds: sanitizeSoundSettings,
  browserNotifications: toggle,
  chatSuggestions: toggle,
  workTransferTokens,
  sidebarOpen: toggle,
  feedOpen: toggle,
  hiddenAccounts(input) {
    const accounts: string[] = [];
    if (Array.isArray(input)) for (const id of input) {
      if (typeof id !== 'string') continue;
      accounts.push(id);
      if (accounts.length === 20) break;
    }
    return accounts;
  },
};

const fields = Object.keys(decode) as (keyof UiPrefs)[];

/** Validate field to field: unknown or corrupted values fall to default. */
export function sanitizePrefs(raw: unknown): UiPrefs {
  const record = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const preferences = { ...DEFAULT_PREFS };
  const read = (field: string) => Object.hasOwn(record, field) ? record[field] : undefined;
  if (read('dayNight') === false) preferences.daylight = 'day';
  const assign = <K extends keyof UiPrefs>(field: K) => {
    const value = decode[field](read(field));
    if (value !== undefined) preferences[field] = value;
  };
  fields.forEach(assign);
  return preferences;
}

export function loadPrefs(storage: StorageLike | null): UiPrefs {
  try {
    const raw = storage?.getItem(PREFS_KEY);
    if (storage === null) return { ...DEFAULT_PREFS };
    return sanitizePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(storage: StorageLike | null, prefs: UiPrefs): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Full or locked storage (anonymous tab): preferences are only valid in this session.
  }
}

/** Part of the preferences the world consumes. */
export function worldOptionsFrom(p: UiPrefs): Partial<WorldOptions> {
  const visual = ['showNames', 'bubbles', 'liveliness'] as const;
  const values = visual.map(key => [key, p[key]] as const);
  const { daylight, theme } = p;
  return { ...Object.fromEntries(values), dayNight: daylight !== 'day', daylight, theme };
}

/** localStorage with protection against browsers that release exception by accessing it. */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
