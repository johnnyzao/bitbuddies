import { expect, it } from 'vitest';
import { privateOfficeAddress } from './settings-owner-access';

const state = { configured: true, linked: true, enabled: true, url: 'https://office.example' };

it('only copies the active owner origin', () => {
  expect(privateOfficeAddress(state)).toBe('https://office.example/');
  for (const key of ['configured', 'linked', 'enabled']) {
    expect(privateOfficeAddress({ ...state, [key]: false })).toBeUndefined();
  }
});

it.each(['', 'invalid', 'http://office.example', 'https://user@office.example', 'https://office.example/path',
  'https://office.example?ticket=test', 'https://office.example#fragment'])('omits private or invalid addresses %s', url => {
  expect(privateOfficeAddress({ ...state, url })).toBeUndefined();
});
