// Scripts and tests use the complete catalogs. Vite substitutes none.ts in the browser,
// whose entry point loads the selected catalog on demand.
import type { Locale } from '../i18n';
import ES from './es.json' with { type: 'json' };
import FR from './fr.json' with { type: 'json' };
import PT_PT from './pt-PT.json' with { type: 'json' };

export const DICTIONARIES: Partial<Record<Locale, Readonly<Record<string, string>>>> = {
  es: ES,
  fr: FR,
  'pt-PT': PT_PT,
};
