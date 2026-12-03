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
