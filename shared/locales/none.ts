// The browser loads the selected catalog on demand.
import type { Locale } from '../i18n';

export const DICTIONARIES: Partial<Record<Locale, Readonly<Record<string, string>>>> = {};
