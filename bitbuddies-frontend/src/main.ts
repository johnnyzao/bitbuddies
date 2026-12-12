// Register the selected catalog before loading modules that translate at initialization.
import { demoInstallHref } from './ui/office-demo';
import { getLocale, registerDictionary, setLocale, type Locale } from '../../shared/i18n';

const LOADERS: Partial<Record<Locale, () => Promise<Readonly<Record<string, string>>>>> = {
  'pt-PT': () => import('../../shared/locales/pt-PT.json').then((module) => module.default),
  es: () => import('../../shared/locales/es.json').then((module) => module.default),
  fr: () => import('../../shared/locales/fr.json').then((module) => module.default),
};

const entry = new URL(location.href);
// The static Pages build has no office server. A bare demo link must stay in the simulator.
const staticDemo = import.meta.env.BASE_URL.endsWith('/demo/');
if (staticDemo && !entry.searchParams.has('mock')) {
  entry.searchParams.set('mock', '1');
  history.replaceState(history.state, '', entry.href);
}
if (demoInstallHref(entry)) {
  const lang = entry.searchParams.get('lang');
  if (lang === 'pt' || lang === 'en') setLocale(lang === 'pt' ? 'pt-PT' : 'en');
}
const locale = getLocale();
const load = LOADERS[locale];
const dictionary = load
  ? load().then((catalog) => registerDictionary(locale, catalog)).catch(() => setLocale('en'))
  : Promise.resolve();
const entryUrl = import.meta.url;
// Away from the host, the office needs the access policy before deciding what to mount.
const ready = import('./net/access').then(({ isLoopbackHostname, loadAccess }) =>
  staticDemo || isLoopbackHostname(location.hostname) ? undefined : loadAccess());
void Promise.all([dictionary, ready]).then(async () => {
  if (!entry.searchParams.has('mock') && entry.searchParams.get('view') === 'projects') {
    const { ownerAccess } = await import('./net/access');
    if (ownerAccess()) {
      const hub = await import('./projects/hub');
      return hub.start(entryUrl);
    }
  }
  (await import('./app')).start(entryUrl);
});
