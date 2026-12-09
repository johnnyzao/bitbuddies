// Register the selected catalog before loading modules that translate at initialization.
import { getLocale, registerDictionary, setLocale, type Locale } from '../../shared/i18n';

const LOADERS: Partial<Record<Locale, () => Promise<Readonly<Record<string, string>>>>> = {
  'pt-PT': () => import('../../shared/locales/pt-PT.json').then((module) => module.default),
  es: () => import('../../shared/locales/es.json').then((module) => module.default),
  fr: () => import('../../shared/locales/fr.json').then((module) => module.default),
};

const locale = getLocale();
const load = LOADERS[locale];
const dictionary = load
  ? load().then((catalog) => registerDictionary(locale, catalog)).catch(() => setLocale('en'))
  : Promise.resolve();
const entryUrl = import.meta.url;
// Away from the host, the office needs the access policy before deciding what to mount.
const ready = import('./net/access').then(({ isLoopbackHostname, loadAccess }) =>
  isLoopbackHostname(location.hostname) ? undefined : loadAccess());
void Promise.all([dictionary, ready]).then(() => import('./app')).then(app => app.start(entryUrl));
