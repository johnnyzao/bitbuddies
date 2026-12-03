import { DICTIONARIES } from './locales/all';
import languageNames from './locales/names.json' with { type: 'json' };

export type Locale = 'pt-PT' | 'en' | 'es' | 'fr';
const DEFAULT_LOCALE: Locale = 'pt-PT';
const languageProfile = {
  pt: { catalog: 'pt-PT', format: 'pt-PT' },
  en: { catalog: 'en', format: 'en-US' },
  es: { catalog: 'es', format: 'es' },
  fr: { catalog: 'fr', format: 'fr-FR' },
} as const;
type Language = keyof typeof languageProfile;

/** Display supported languages in selector order. */
export const LOCALES = Object.values(languageProfile).map(({ catalog: id }) => ({ id, name: languageNames[id] }));

/** Browser storage key for the language preference. */
export const LOCALE_STORAGE_KEY = 'bitbuddies:locale';

/** The browser loads the selected catalog on demand. */
type Catalog = Readonly<Record<string, string>>;
const catalogs = new Map<Locale, Catalog>(Object.entries(DICTIONARIES) as [Locale, Catalog][]);

/** Register the active catalog before mounting the browser interface. */
export function registerDictionary(l: Locale, dict: Readonly<Record<string, string>>): void {
  catalogs.set(l, dict);
}

/** Also recognize Portuguese locale codes saved by earlier versions. */
export function normalizeLocale(v: string | null | undefined): Locale | undefined {
  const stem = v?.trim().toLowerCase().split(/[-_]/, 1)[0];
  if (stem && Object.hasOwn(languageProfile, stem)) return languageProfile[stem as Language].catalog;
}

/** The browser language takes over when the saved preference is missing or invalid. */
export function getLocalePreference(): Locale | undefined {
  try {
    return normalizeLocale(globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return undefined;
  }
}

function firstLocale(tags: Iterable<string | null | undefined>, allowEnglish: boolean): Locale | undefined {
  for (const tag of tags) {
    const locale = normalizeLocale(tag);
    if (locale && (allowEnglish || locale !== 'en')) return locale;
  }
}

/**
 * Server language for activities, notices, and logs. BITBUDDIES_LANG accepts any supported locale.
 * System settings and Intl can select Portuguese, Spanish, or French. English requires an explicit override
 * because many machines and containers use en-US by default.
 */
export function serverLocale(env: Record<string, string | undefined>, intl?: string): Locale {
  return normalizeLocale(env.BITBUDDIES_LANG)
    ?? firstLocale([env.LC_ALL, env.LC_MESSAGES, env.LANG, intl], false)
    ?? DEFAULT_LOCALE;
}

function detect(): Locale {
  const g = globalThis as {
    window?: unknown;
    process?: { env?: Record<string, string | undefined> };
  };
  if (g.window !== undefined) {
    const preference = getLocalePreference();
    if (preference) return preference;
    const browser = globalThis.navigator;
    const tags = browser?.languages?.length ? browser.languages : [browser?.language];
    return firstLocale(tags, true) ?? DEFAULT_LOCALE;
  }
  const env = g.process?.env ?? {};
  // Keep the test locale deterministic across machines.
  if (env.VITEST) return normalizeLocale(env.BITBUDDIES_LANG_TEST) ?? 'en';
  let intl: string | undefined;
  try {
    intl = Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    intl = undefined;
  }
  return serverLocale(env, intl);
}

let current: Locale = detect();

export function getLocale(): Locale {
  return current;
}

/** Set the active locale. Switching languages from the UI reloads the page. */
export function setLocale(l: Locale): void {
  current = l;
}

/**
 * Translate an English source message. Numbered placeholders ({0}, {1}, …) use positional arguments.
 * Translations may reorder placeholders. Missing translations fall back to the English source.
 */
export function tr(src: string, args?: readonly unknown[]): string {
  const catalog = catalogs.get(current);
  const template = catalog && Object.hasOwn(catalog, src) ? catalog[src] : src;
  if (!args?.length) return template;

  let parts: string[] | undefined;
  let written = 0;
  for (let open = template.indexOf('{'); open >= 0; open = template.indexOf('{', open + 1)) {
    let tail = open + 1;
    let index = 0;
    for (; tail < template.length; tail++) {
      const digit = template.charCodeAt(tail) - 48;
      if (digit < 0 || digit > 9) break;
      index = index * 10 + digit;
    }
    if (tail === open + 1 || template[tail] !== '}' || index >= args.length) continue;
    (parts ??= []).push(template.slice(written, open), String(args[index]));
    written = tail + 1;
    open = tail;
  }
  return parts ? parts.join('') + template.slice(written) : template;
}

/** Language tag for Intl date and number formatting. */
export function intlLocale(): string {
  const language = current === 'pt-PT' ? 'pt' : current;
  return languageProfile[language].format;
}
