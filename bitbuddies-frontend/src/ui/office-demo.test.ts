import { expect, it } from 'vitest';
import { interactiveDemoHref, officeReturnHref } from './office-demo';

const origin = 'http://127.0.0.1:5911';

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
