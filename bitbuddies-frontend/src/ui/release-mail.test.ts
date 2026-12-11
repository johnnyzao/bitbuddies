import { expect, it } from 'vitest';
import { MAIL_TIMING, releaseCarAt, releaseCourierAt, releaseEnvelopeAt } from '../world/release-mail-motion';
import { deliveredAt, mailIsDue, nextMailRecord, RELEASE_REMINDER_MS, ReleaseMailMemory } from './release-mail-state';

it('aligns the car before opening the door and keeps it still while the courier steps onto the pavement', () => {
  const parked = releaseCarAt(MAIL_TIMING.park)!;
  const opening = releaseCarAt(MAIL_TIMING.stepOut)!;
  expect(releaseCarAt(MAIL_TIMING.park - 75)?.y).toBe(parked.y);
  expect(opening).toMatchObject({ x: parked.x, y: parked.y, door: 1 });
  expect(releaseCourierAt(MAIL_TIMING.stepOut - 1)).toBeNull();
  expect(releaseCourierAt(MAIL_TIMING.sidewalk)!.y).toBeLessThan(parked.y);
  expect(releaseCarAt(MAIL_TIMING.shut)?.door).toBe(0);
  expect(releaseCarAt(MAIL_TIMING.carLeaves + 500)!.x).toBeGreaterThan(parked.x);
  expect(releaseEnvelopeAt(MAIL_TIMING.deposit - 1)).not.toBeNull();
  expect(releaseEnvelopeAt(MAIL_TIMING.deposit)).toBeNull();
});

it('retains the letter during a reminder and does not send releases already filed', () => {
  const start = 10_000;
  const first = nextMailRecord(undefined, start);
  expect(deliveredAt(first, start + MAIL_TIMING.deposit - 1)).toBeNull();
  expect(mailIsDue(first, start + RELEASE_REMINDER_MS)).toBe(false);
  const next = start + MAIL_TIMING.deposit + RELEASE_REMINDER_MS;
  expect(mailIsDue(first, next)).toBe(true);
  const reminder = nextMailRecord(first, next);
  expect(deliveredAt(reminder, next)).toBe(start + MAIL_TIMING.deposit);
  expect(deliveredAt(reminder, next + MAIL_TIMING.deposit)).toBe(next + MAIL_TIMING.deposit);
  expect(mailIsDue({ ...first, disposition: 'later' }, next)).toBe(false);
  expect(mailIsDue({ ...first, disposition: 'read' }, next)).toBe(false);
});

it('shares a release record with other tabs and keeps a local decision if storage becomes read-only', () => {
  const records = new Map<string, string>();
  let writable = true;
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem(key: string, value: string) {
      if (!writable) throw new Error('read only');
      records.set(key, value);
    },
  };
  const firstTab = new ReleaseMailMemory(storage);
  const secondTab = new ReleaseMailMemory(storage);
  const record = nextMailRecord(undefined, 20_000);
  firstTab.write('release:1.2.0', record);
  expect(secondTab.read('release:1.2.0')).toMatchObject(record);
  expect(secondTab.read('release:1.3.0')).toBeUndefined();
  writable = false;
  secondTab.write('release:1.2.0', { ...record, disposition: 'read' });
  expect(secondTab.read('release:1.2.0')?.disposition).toBe('read');
});
