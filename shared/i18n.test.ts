import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLocale, intlLocale, normalizeLocale, serverLocale, setLocale, tr } from './i18n';

import { DICTIONARIES } from './locales/all';

const placeholders = (s: string) => new Set(s.match(/\{\w+\}/g) ?? []);

describe('i18n', () => {
  afterEach(() => {
    setLocale('en');
    vi.unstubAllGlobals();
  });

  it('uses the same test locale on every machine', () => {
    expect(getLocale()).toBe('en');
    expect(intlLocale()).toBe('en-US');
  });

  it('recognizes language tags used by browsers and operating systems', () => {
    const aliases = {
      fr: ['fr', 'fr-CA', 'fr_FR.UTF-8'],
      'pt-PT': ['pt', 'pt_PT', 'pt-BR'],
      en: ['en-US'],
      es: ['es_AR.UTF-8'],
    };
    for (const [locale, tags] of Object.entries(aliases)) {
      expect(tags.map(tag => normalizeLocale(tag))).toEqual(tags.map(() => locale));
    }
    expect(['de-DE', '', null].map(tag => normalizeLocale(tag))).toEqual(Array(3).fill(undefined));
  });

  it('translates into Portuguese and interpolates arguments', () => {
    setLocale('pt-PT');
    expect(tr("Reading {0}", ['app.ts'])).toBe(DICTIONARIES['pt-PT']!["Reading {0}"].replace('{0}', 'app.ts'));
    expect(tr("Reception")).toBe(DICTIONARIES['pt-PT']!["Reception"]);
    expect(tr("Kitchen")).toBe(DICTIONARIES['pt-PT']!["Kitchen"]);
    expect(tr("Restrooms")).toBe(DICTIONARIES['pt-PT']!["Restrooms"]);
    expect(tr("Lounge")).toBe(DICTIONARIES['pt-PT']!["Lounge"]);
    expect(tr("An untranslated message")).toBe('An untranslated message');
  });

  it.each([
    { saved: null, browser: { languages: ['en-US'] }, expected: 'en' },
    { saved: 'auto', browser: { languages: ['de-DE', 'fr-CA'] }, expected: 'fr' },
    { saved: 'de-DE', browser: { languages: [], language: 'es-MX' }, expected: 'es' },
    { saved: null, browser: { languages: ['de-DE'] }, expected: 'pt-PT' },
    { saved: null, browser: undefined, expected: 'pt-PT' },
    { saved: 'en', browser: { languages: ['fr-FR'] }, expected: 'en' },
    { saved: 'pt-BR', browser: { languages: ['en-GB'] }, expected: 'pt-PT' },
  ])('uses $expected in the browser with preference $saved and languages $browser', async ({ saved, browser, expected }) => {
    vi.resetModules();
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', browser);
    vi.stubGlobal('localStorage', { getItem: () => saved });
    expect((await import('./i18n')).getLocale()).toBe(expected);
  });

  it('ignores a language saved by a different application', async () => {
    vi.resetModules();
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { languages: ['en-US'] });
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'legacy-workspace:locale' ? 'fr' : null });
    expect((await import('./i18n')).getLocale()).toBe('en');
  });

  it('uses the browser language when the preference is unavailable', async () => {
    vi.resetModules();
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { languages: ['es-ES'] });
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('storage blocked'); } });
    expect((await import('./i18n')).getLocale()).toBe('es');
  });

  it('translates into French and uses the French Intl tag', () => {
    setLocale('fr');
    expect(tr("Reading {0}", ['app.ts'])).toBe(DICTIONARIES['fr']!["Reading {0}"].replace('{0}', 'app.ts'));
    expect(tr("An untranslated message")).toBe('An untranslated message');
    expect(intlLocale()).toBe('fr-FR');
  });

  it('preserves named placeholders and numbered placeholders without arguments', () => {
    setLocale('pt-PT');
    expect(tr("Mark {a}–{b} on the board. 🏆")).toBe('Marca {a}–{b} no quadro. 🏆');
    expect(tr("{0} and {1}", ['one'])).toBe('one and {1}');
  });

  it('only expands numbered source slots, once, including nested braces and leading zeroes', () => {
    expect(tr('a {{00}} {2} {01} {-1} {１} {} {first} {1', ['{1}', '$&'])).toBe('a {{1}} {2} $& {-1} {１} {} {first} {1');
    expect(tr('{0} {1} {99999999999999999999999999}', [undefined, null])).toBe('undefined null {99999999999999999999999999}');
  });

  it('requires an explicit setting to select English on the server', () => {
    expect(serverLocale({ BITBUDDIES_LANG: 'en' }, 'pt-BR')).toBe('en');
    expect(serverLocale({ BITBUDDIES_LANG: 'es-MX', LANG: 'fr_FR.UTF-8' })).toBe('es');
    expect(serverLocale({ LANG: 'en_US.UTF-8' }, 'en-US')).toBe('pt-PT');
    expect(serverLocale({}, 'en-US')).toBe('pt-PT');
    expect(serverLocale({ LANG: 'en_US.UTF-8' }, 'pt-BR')).toBe('pt-PT');
    expect(serverLocale({ LANG: 'fr_FR.UTF-8' })).toBe('fr');
    expect(serverLocale({ LC_ALL: 'es_ES.UTF-8', LANG: 'en_US.UTF-8' })).toBe('es');
    expect(serverLocale({}, 'es-AR')).toBe('es');
  });

  it('uses the English and Spanish Intl tags', () => {
    setLocale('en');
    expect(intlLocale()).toBe('en-US');
    expect(tr('Reading {0}', ['app.ts'])).toBe('Reading app.ts');
    setLocale('es');
    expect(intlLocale()).toBe('es');
  });

  it('keeps translations nonempty and preserves placeholders', () => {
    for (const [lang, dict] of Object.entries(DICTIONARIES)) {
      for (const [source, translation] of Object.entries(dict)) {
        expect(translation.trim(), `${lang}: ${source}`).not.toBe('');
        const original = placeholders(source);
        for (const p of placeholders(translation)) expect(original.has(p), `${lang}: ${source} -> ${translation}`).toBe(true);
        if (lang !== 'fr') for (const p of original) expect(placeholders(translation).has(p), `${lang}: ${source} -> ${translation}`).toBe(true);
      }
    }
  });
});
