import { PART_KEYS, parseAppearanceParts, type AppearanceParts } from '../../../../shared/appearance';
import type { Appearance } from '../api';
import { appearanceKey } from './appearance';
import { bitbuddiesAppearance, comparisonSeeds } from './cast';

export const PLAYER_APPEARANCE_STORAGE_KEY = 'bitbuddies.player.appearance.v1';
export const PLAYER_WARDROBE_STORAGE_KEY = 'bitbuddies.player.wardrobe.v1';
export const PLAYER_APPEARANCE_LOCAL_DRAFT_KEY = 'bitbuddies.player.localDraft.v1';
export const WARDROBE_SLOT_COUNT = 8;

const DEFAULT_SLOT_SEEDS = [0, 2, 6] as const;
const DEFAULT_SLOT_NAMES = ['Office day', 'Circuit stroll', 'Studio night'] as const;

export interface WardrobeSlot {
  name: string;
  appearance: Appearance;
}

interface StoredAppearance {
  look: Appearance['look'];
  parts: AppearanceParts;
}

function defaultPlayerAppearance(): Appearance {
  return bitbuddiesAppearance(comparisonSeeds[0]);
}

function isLook(value: unknown): value is Appearance['look'] {
  return value === 'f' || value === 'm';
}

function serializeAppearance(appearance: Appearance): StoredAppearance {
  const parts: AppearanceParts = {};
  for (const key of PART_KEYS) {
    const value = appearance[key];
    if (value !== undefined) {
      (parts as Record<string, unknown>)[key] = value;
    }
  }
  return { look: appearance.look, parts };
}

export function sanitizeCircuitAppearance(raw: unknown): Appearance | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!isLook(record.look)) return null;

  let rawParts: unknown;
  if ('parts' in record) {
    rawParts = record.parts;
  } else {
    const candidate: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      if (key === 'look' || key === 'lanyard' || value === undefined) continue;
      candidate[key] = value;
    }
    rawParts = candidate;
  }

  const parts = parseAppearanceParts(rawParts);
  if (!parts) return null;

  return {
    ...defaultPlayerAppearance(),
    ...parts,
    look: record.look,
    lanyard: null,
  };
}

export function serializeWireAppearance(appearance: Appearance): Record<string, string> {
  const normalized = sanitizeCircuitAppearance(appearance) ?? defaultPlayerAppearance();
  const wire: Record<string, string> = { look: normalized.look };
  for (const key of PART_KEYS) {
    const value = normalized[key];
    if (typeof value === 'string') {
      wire[key] = value;
    }
  }
  return wire;
}

export function serializeWireWardrobe(
  slots: readonly (WardrobeSlot | null)[],
): ({ name: string; appearance: Record<string, string> } | null)[] {
  const wire: ({ name: string; appearance: Record<string, string> } | null)[] = [];
  for (let i = 0; i < WARDROBE_SLOT_COUNT; i++) {
    const slot = slots[i];
    if (!slot) {
      wire.push(null);
      continue;
    }
    const appearance = sanitizeCircuitAppearance(slot.appearance);
    if (!appearance) {
      wire.push(null);
      continue;
    }
    const cleanName = slot.name.replace(/\p{Cc}/gu, '').trim().slice(0, 32) || `Outfit ${i + 1}`;
    wire.push({
      name: cleanName,
      appearance: serializeWireAppearance(appearance),
    });
  }
  return wire;
}

function readStorage(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function removeStorage(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function hasStoredCircuitPlayerAppearance(): boolean {
  const raw = readStorage(PLAYER_APPEARANCE_STORAGE_KEY);
  if (!raw) return false;
  try {
    return sanitizeCircuitAppearance(JSON.parse(raw)) !== null;
  } catch {
    return false;
  }
}

export function hasStoredCircuitPlayerWardrobe(): boolean {
  return readStorage(PLAYER_WARDROBE_STORAGE_KEY) !== null;
}

export function markCircuitPlayerLocalDraft(dirty: boolean): void {
  if (dirty) writeStorage(PLAYER_APPEARANCE_LOCAL_DRAFT_KEY, '1');
  else removeStorage(PLAYER_APPEARANCE_LOCAL_DRAFT_KEY);
}

export function hasCircuitPlayerLocalDraft(): boolean {
  return readStorage(PLAYER_APPEARANCE_LOCAL_DRAFT_KEY) === '1' && hasStoredCircuitPlayerAppearance();
}

export function sameCircuitAppearance(left: unknown, right: unknown): boolean {
  const a = sanitizeCircuitAppearance(left);
  const b = sanitizeCircuitAppearance(right);
  return Boolean(a && b && appearanceKey(a) === appearanceKey(b));
}

function loadStoredPlayerAppearance(): Appearance {
  const raw = readStorage(PLAYER_APPEARANCE_STORAGE_KEY);
  if (!raw) return defaultPlayerAppearance();
  try {
    return sanitizeCircuitAppearance(JSON.parse(raw)) ?? defaultPlayerAppearance();
  } catch {
    return defaultPlayerAppearance();
  }
}

/** The Circuit's local player wears the same outfit on the street and in the office. */
export let circuitPlayerAppearance: Appearance = loadStoredPlayerAppearance();

const listeners = new Set<(appearance: Appearance) => void>();

/**
 * The released street bundles its own copy of this module, so the office and
 * the street keep separate state in the same tab. The storage event only
 * reaches other documents; this event tells every copy in this one.
 */
export const PLAYER_APPEARANCE_SYNC_EVENT = 'bitbuddies:player-appearance';

function notifyListeners(appearance: Appearance): void {
  for (const listener of listeners) {
    listener({ ...appearance });
  }
}

function announceStoredAppearance(): void {
  try {
    globalThis.window?.dispatchEvent(new Event(PLAYER_APPEARANCE_SYNC_EVENT));
  } catch {
    // Without a window there is no other copy to update.
  }
}

function syncFromStorage(): void {
  const next = loadStoredPlayerAppearance();
  if (appearanceKey(next) === appearanceKey(circuitPlayerAppearance)) return;
  circuitPlayerAppearance = next;
  notifyListeners(next);
}

export function getCircuitPlayerAppearance(): Appearance {
  return { ...circuitPlayerAppearance };
}

export function saveCircuitPlayerAppearance(next: Appearance): Appearance {
  const normalized = sanitizeCircuitAppearance(next) ?? defaultPlayerAppearance();
  circuitPlayerAppearance = normalized;
  writeStorage(PLAYER_APPEARANCE_STORAGE_KEY, JSON.stringify(serializeAppearance(normalized)));
  markCircuitPlayerLocalDraft(true);
  notifyListeners(normalized);
  announceStoredAppearance();
  return { ...normalized };
}

export function subscribeCircuitPlayerAppearance(listener: (appearance: Appearance) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reload from localStorage (used by tests and cross-tab storage sync). */
export function reloadCircuitPlayerAppearance(): Appearance {
  circuitPlayerAppearance = loadStoredPlayerAppearance();
  return { ...circuitPlayerAppearance };
}

function createDefaultWardrobeSlots(defaultNames: readonly string[] = DEFAULT_SLOT_NAMES): (WardrobeSlot | null)[] {
  const slots: (WardrobeSlot | null)[] = [];
  for (let i = 0; i < WARDROBE_SLOT_COUNT; i++) {
    if (i < DEFAULT_SLOT_SEEDS.length) {
      const seed = comparisonSeeds[DEFAULT_SLOT_SEEDS[i] % comparisonSeeds.length];
      slots.push({
        name: defaultNames[i] ?? DEFAULT_SLOT_NAMES[i] ?? `Outfit ${i + 1}`,
        appearance: bitbuddiesAppearance(seed),
      });
    } else {
      slots.push(null);
    }
  }
  return slots;
}

export function loadWardrobeSlots(defaultNames?: readonly string[]): (WardrobeSlot | null)[] {
  const raw = readStorage(PLAYER_WARDROBE_STORAGE_KEY);
  if (!raw) return createDefaultWardrobeSlots(defaultNames);
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== WARDROBE_SLOT_COUNT) {
      return createDefaultWardrobeSlots(defaultNames);
    }
    return parsed.map((entry, index) => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as { name?: unknown; appearance?: unknown };
      const appearance = sanitizeCircuitAppearance(item.appearance);
      if (!appearance) return null;
      const name = typeof item.name === 'string' && item.name.trim()
        ? item.name.trim()
        : `Outfit ${index + 1}`;
      return { name, appearance };
    });
  } catch {
    return createDefaultWardrobeSlots(defaultNames);
  }
}

export function saveWardrobeSlots(slots: readonly (WardrobeSlot | null)[]): void {
  const normalized: ({ name: string; appearance: StoredAppearance } | null)[] = [];
  for (let i = 0; i < WARDROBE_SLOT_COUNT; i++) {
    const slot = slots[i];
    if (!slot) {
      normalized.push(null);
      continue;
    }
    const appearance = sanitizeCircuitAppearance(slot.appearance);
    if (!appearance) {
      normalized.push(null);
      continue;
    }
    normalized.push({
      name: slot.name.trim() || `Outfit ${i + 1}`,
      appearance: serializeAppearance(appearance),
    });
  }
  writeStorage(PLAYER_WARDROBE_STORAGE_KEY, JSON.stringify(normalized));
}

function wardrobeSlotsEqual(
  a: readonly (WardrobeSlot | null)[],
  b: readonly (WardrobeSlot | null)[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === null && right === null) continue;
    if (!left || !right) return false;
    if (left.name !== right.name || appearanceKey(left.appearance) !== appearanceKey(right.appearance)) {
      return false;
    }
  }
  return true;
}

/** Hydrate local appearance and wardrobe from the signed-in Circuit account profile. */
export function hydrateCircuitAccountAppearance(profile: { appearance?: unknown; wardrobe?: unknown }): boolean {
  let changed = false;

  if (profile.appearance !== undefined) {
    const nextAppearance = sanitizeCircuitAppearance(profile.appearance);
    if (nextAppearance) {
      markCircuitPlayerLocalDraft(false);
      if (appearanceKey(nextAppearance) !== appearanceKey(circuitPlayerAppearance)) {
        circuitPlayerAppearance = nextAppearance;
        writeStorage(PLAYER_APPEARANCE_STORAGE_KEY, JSON.stringify(serializeAppearance(nextAppearance)));
        notifyListeners(nextAppearance);
        announceStoredAppearance();
        changed = true;
      }
    }
  }

  if (Array.isArray(profile.wardrobe) && profile.wardrobe.length >= 1 && profile.wardrobe.length <= WARDROBE_SLOT_COUNT) {
    const parsedSlots: (WardrobeSlot | null)[] = [];
    let valid = true;
    for (const entry of profile.wardrobe) {
      if (entry === null) {
        parsedSlots.push(null);
        continue;
      }
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        valid = false;
        break;
      }
      const item = entry as { name?: unknown; appearance?: unknown };
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const appearance = sanitizeCircuitAppearance(item.appearance);
      if (!name || name.length > 32 || /\p{Cc}/u.test(name) || !appearance) {
        valid = false;
        break;
      }
      parsedSlots.push({ name, appearance });
    }
    if (valid) {
      while (parsedSlots.length < WARDROBE_SLOT_COUNT) parsedSlots.push(null);
      const currentSlots = loadWardrobeSlots();
      if (!wardrobeSlotsEqual(currentSlots, parsedSlots)) {
        saveWardrobeSlots(parsedSlots);
        changed = true;
      }
    }
  }

  return changed;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== PLAYER_APPEARANCE_STORAGE_KEY) return;
    syncFromStorage();
  });
  window.addEventListener(PLAYER_APPEARANCE_SYNC_EVENT, syncFromStorage);
}
