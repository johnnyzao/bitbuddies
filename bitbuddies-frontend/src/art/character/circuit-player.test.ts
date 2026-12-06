import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bitbuddiesAppearance, comparisonSeeds } from './cast';
import {
  PLAYER_APPEARANCE_LOCAL_DRAFT_KEY,
  PLAYER_APPEARANCE_STORAGE_KEY,
  PLAYER_WARDROBE_STORAGE_KEY,
  WARDROBE_SLOT_COUNT,
  circuitPlayerAppearance,
  getCircuitPlayerAppearance,
  hasCircuitPlayerLocalDraft,
  hasStoredCircuitPlayerAppearance,
  hydrateCircuitAccountAppearance,
  loadWardrobeSlots,
  markCircuitPlayerLocalDraft,
  reloadCircuitPlayerAppearance,
  sameCircuitAppearance,
  saveCircuitPlayerAppearance,
  saveWardrobeSlots,
  serializeWireAppearance,
  serializeWireWardrobe,
  subscribeCircuitPlayerAppearance,
} from './circuit-player';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

describe('circuit player appearance and wardrobe storage', () => {
  const originalStorage = globalThis.localStorage;
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    reloadCircuitPlayerAppearance();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('falls back to the default BitBuddies appearance when storage is empty or invalid', () => {
    const fallback = bitbuddiesAppearance(comparisonSeeds[0]);
    expect(getCircuitPlayerAppearance()).toEqual(fallback);

    storage.setItem(PLAYER_APPEARANCE_STORAGE_KEY, '{not-json');
    expect(reloadCircuitPlayerAppearance()).toEqual(fallback);

    storage.setItem(PLAYER_APPEARANCE_STORAGE_KEY, JSON.stringify({ look: 'x', parts: { top: '#112233' } }));
    expect(reloadCircuitPlayerAppearance()).toEqual(fallback);

    storage.setItem(PLAYER_APPEARANCE_STORAGE_KEY, JSON.stringify({ look: 'f', parts: { unknownKey: '#112233' } }));
    expect(reloadCircuitPlayerAppearance()).toEqual(fallback);

    storage.setItem(PLAYER_APPEARANCE_STORAGE_KEY, JSON.stringify({ look: 'm', parts: { top: 'not-a-color' } }));
    expect(reloadCircuitPlayerAppearance()).toEqual(fallback);
  });

  it('persists, reloads, and updates the live appearance binding', () => {
    const custom = {
      ...bitbuddiesAppearance(comparisonSeeds[2]),
      look: 'f' as const,
      topStyle: 'hoodie' as const,
      top: '#a9e9e9',
      shoes: '#242b33',
    };

    const saved = saveCircuitPlayerAppearance(custom);
    expect(saved).toEqual(custom);
    expect(circuitPlayerAppearance).toEqual(custom);
    expect(getCircuitPlayerAppearance()).toEqual(custom);

    const reloaded = reloadCircuitPlayerAppearance();
    expect(reloaded).toEqual(custom);
  });

  it('notifies subscribers on save and stops notifying after unsubscribe', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCircuitPlayerAppearance(listener);

    const next = { ...bitbuddiesAppearance(comparisonSeeds[1]), top: '#4f9185' };
    saveCircuitPlayerAppearance(next);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(next);

    unsubscribe();
    saveCircuitPlayerAppearance({ ...next, top: '#bc6054' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('pre-seeds 3 outfits and 5 empty slots on first use, and persists slot updates', () => {
    const defaults = loadWardrobeSlots();
    expect(defaults).toHaveLength(WARDROBE_SLOT_COUNT);
    expect(defaults.slice(0, 3).every((slot) => slot !== null)).toBe(true);
    expect(defaults.slice(3).every((slot) => slot === null)).toBe(true);

    const customAppearance = { ...bitbuddiesAppearance(comparisonSeeds[5]), top: '#147377' };
    const updated = [...defaults];
    updated[3] = { name: 'Night walk', appearance: customAppearance };
    updated[1] = null;
    saveWardrobeSlots(updated);

    expect(storage.getItem(PLAYER_WARDROBE_STORAGE_KEY)).toBeTruthy();
    const loaded = loadWardrobeSlots();
    expect(loaded[1]).toBeNull();
    expect(loaded[3]).toEqual({ name: 'Night walk', appearance: customAppearance });
  });

  it('hydrates appearance and wardrobe from account profile, notifies subscribers, and ignores invalid data', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCircuitPlayerAppearance(listener);

    const remoteAppearance = {
      ...bitbuddiesAppearance(comparisonSeeds[4]),
      look: 'm' as const,
      topStyle: 'jacket' as const,
      top: '#405c8a',
    };
    const wireAppearance = serializeWireAppearance(remoteAppearance);
    expect('lanyard' in wireAppearance).toBe(false);

    const wireWardrobe = serializeWireWardrobe([
      { name: 'Cloud outfit', appearance: remoteAppearance },
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);

    const changed = hydrateCircuitAccountAppearance({
      appearance: wireAppearance,
      wardrobe: wireWardrobe,
    });
    expect(changed).toBe(true);
    expect(getCircuitPlayerAppearance()).toEqual(remoteAppearance);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(remoteAppearance);
    expect(loadWardrobeSlots()[0]).toEqual({ name: 'Cloud outfit', appearance: remoteAppearance });
    expect(loadWardrobeSlots()[1]).toBeNull();

    // Re-hydrating identical data is a no-op.
    expect(hydrateCircuitAccountAppearance({ appearance: wireAppearance, wardrobe: wireWardrobe })).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    // Invalid payloads do not overwrite valid local state.
    expect(hydrateCircuitAccountAppearance({ appearance: { look: 'z' }, wardrobe: [{ name: '', appearance: {} }] })).toBe(false);
    expect(getCircuitPlayerAppearance()).toEqual(remoteAppearance);

    unsubscribe();
  });

  it('tracks local draft edits before Circuit sign-in and clears the draft on sync or hydration', () => {
    expect(hasStoredCircuitPlayerAppearance()).toBe(false);
    expect(hasCircuitPlayerLocalDraft()).toBe(false);

    const localLook = {
      ...bitbuddiesAppearance(comparisonSeeds[1]),
      look: 'f' as const,
      topStyle: 'hoodie' as const,
      top: '#a9e9e9',
    };
    saveCircuitPlayerAppearance(localLook);
    expect(hasStoredCircuitPlayerAppearance()).toBe(true);
    expect(hasCircuitPlayerLocalDraft()).toBe(true);
    expect(storage.getItem(PLAYER_APPEARANCE_LOCAL_DRAFT_KEY)).toBe('1');

    const otherLook = {
      ...bitbuddiesAppearance(comparisonSeeds[3]),
      look: 'm' as const,
      topStyle: 'jacket' as const,
      top: '#405c8a',
    };
    expect(sameCircuitAppearance(localLook, serializeWireAppearance(localLook))).toBe(true);
    expect(sameCircuitAppearance(localLook, serializeWireAppearance(otherLook))).toBe(false);

    // Explicit clear (after server save_appearance confirms).
    markCircuitPlayerLocalDraft(false);
    expect(hasCircuitPlayerLocalDraft()).toBe(false);
    expect(hasStoredCircuitPlayerAppearance()).toBe(true);

    // Editing again sets local draft, and hydrating from account clears it.
    saveCircuitPlayerAppearance(localLook);
    expect(hasCircuitPlayerLocalDraft()).toBe(true);
    hydrateCircuitAccountAppearance({ appearance: serializeWireAppearance(otherLook) });
    expect(hasCircuitPlayerLocalDraft()).toBe(false);
    expect(getCircuitPlayerAppearance()).toEqual(otherLook);
  });
});

describe('circuit player appearance across bundled copies', () => {
  const originalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: originalStorage, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true, writable: true });
    vi.resetModules();
  });

  it('dresses the street copy when the office copy applies an outfit in the same tab', async () => {
    Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true, writable: true });
    Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true, writable: true });
    // The released street ships its own copy of the module, as two fresh imports do here.
    vi.resetModules();
    const office = await import('./circuit-player');
    vi.resetModules();
    const street = await import('./circuit-player');
    expect(street).not.toBe(office);

    const outfit = { ...bitbuddiesAppearance(comparisonSeeds[2]), lanyard: null };
    const redraw = vi.fn();
    street.subscribeCircuitPlayerAppearance(redraw);

    office.saveCircuitPlayerAppearance(outfit);

    expect(sameCircuitAppearance(street.getCircuitPlayerAppearance(), outfit)).toBe(true);
    expect(redraw).toHaveBeenCalledTimes(1);

    office.saveCircuitPlayerAppearance(outfit);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
});
