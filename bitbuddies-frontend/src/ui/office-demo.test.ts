import { expect, it } from 'vitest';
import { demoInstallHref, interactiveDemoHref, officeReturnHref } from './office-demo';

const origin = 'http://127.0.0.1:5911';

it('returns from a Pages decision to its own guide with just the public cohort', () => {
  const demo = new URL(origin + '/bitbuddies/demo/?mock=1&via=circuit&lang=en&pilot=9&agent=private#detail');
  expect(demoInstallHref(demo)).toBe(origin + '/bitbuddies/instalar.html?via=circuit&lang=en&pilot=9');
  demo.searchParams.set('pilot', '0');
  expect(demoInstallHref(demo)).toBe(origin + '/bitbuddies/instalar.html?via=circuit&lang=en');
});

it.each(['/?mock=1&via=site', '/demo/?mock=1', '/demo/?via=site', '/demo/?mock=1&via=site&return=office',
  '/demo/?mock=1&via=other'])('keeps the guide out of unrelated sessions %s', path => {
  expect(demoInstallHref(new URL(origin + path))).toBeUndefined();
});

it.each(['office', 'circuit', 'native-circuit'] as const)('returns from the demo to the %s entry', arrival => {
  const demo = new URL(interactiveDemoHref(new URL(origin + '/?from=circuit&agent=private#detail'), arrival));
  expect(demo.href).toBe(origin + '/?mock=1&return=' + arrival);
  expect(officeReturnHref(demo)).toBe(origin + '/' + (arrival === 'office' ? '' : '?from=' + arrival));
});

it('does not send standalone demos or arbitrary destinations to a return URL', () => {
  expect(officeReturnHref(new URL(origin + '/?mock=1'))).toBeUndefined();
  expect(officeReturnHref(new URL(origin + '/?return=office'))).toBeUndefined();
  expect(officeReturnHref(new URL(origin + '/?mock=1&return=//example.test'))).toBeUndefined();
});
