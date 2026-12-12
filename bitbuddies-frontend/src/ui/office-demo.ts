// The Pages demo is a sibling of the guide. Never forward a private deep link or a return URL.
export function demoInstallHref(current: URL): string | undefined {
  const params = current.searchParams;
  const via = params.get('via');
  if (!/\/demo\/(?:index\.html)?$/.test(current.pathname) || params.get('mock') !== '1'
    || params.has('return') || (via !== 'site' && via !== 'circuit')) return;
  const guide = new URL('../instalar.html', current);
  guide.searchParams.set('via', via);
  guide.searchParams.set('lang', params.get('lang') === 'en' ? 'en' : 'pt');
  const pilot = params.get('pilot');
  if (pilot === '9' || pilot === '15' || pilot === '39') guide.searchParams.set('pilot', pilot);
  return guide.href;
}

type OfficeArrival = 'office' | 'circuit' | 'native-circuit';

function officeUrl(current: URL): URL {
  const url = new URL(current);
  url.search = '';
  url.hash = '';
  return url;
}

/** Run the simulator on the same origin. Only carry the office entry context, not deep links. */
export function interactiveDemoHref(current: URL, arrival: OfficeArrival): string {
  const demo = officeUrl(current);
  demo.searchParams.set('mock', '1');
  demo.searchParams.set('return', arrival);
  return demo.href;
}

export function officeReturnHref(current: URL): string | undefined {
  if (!current.searchParams.has('mock')) return;
  const arrival = current.searchParams.get('return');
  if (arrival !== 'office' && arrival !== 'circuit' && arrival !== 'native-circuit') return;
  const office = officeUrl(current);
  if (arrival !== 'office') office.searchParams.set('from', arrival);
  return office.href;
}
