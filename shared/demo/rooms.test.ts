import { describe, expect, it } from 'vitest';
import approvedCast from '../bitbuddies-human-cast.json';
import { chooseDemoName, demoCast } from './cast';
import { DemoRoomLedger } from './rooms';
import { PROJECTS } from './workloads';

describe('mock office rooms and cast', () => {
  it('reserves one slot per open project and only reuses a vacancy after cooldown', () => {
    const ledger = new DemoRoomLedger();
    const prefix = 'demo:';
    const first = ledger.acquire(prefix, PROJECTS[0], 1500);
    expect(ledger.acquire(prefix, PROJECTS[0], 100_000)).toEqual({ room: first.room, created: false });
    expect(ledger.acquire(prefix, PROJECTS[1], 1500).room.slot).toBe(1);
    expect(ledger.retireVacant(new Set([prefix + PROJECTS[1].root]), 2000)).toBe(true);
    expect(ledger.acquire(prefix, PROJECTS[2], 31_999).room.slot).toBe(2);
    expect(ledger.acquire(prefix, PROJECTS[0], 32_000).room.slot).toBe(0);
    expect([...ledger.values()].map(room => room.slot)).toEqual([1, 2, 0]);
    expect(ledger.title('unknown')).toBe('');
  });

  it('uses the approved cast and never takes noncanonical suffixes as occupied', () => {
    expect(demoCast).toEqual(approvedCast);
    const roster = new Set(demoCast.map(row => row.name));
    const free = chooseDemoName('demo fixture', new Set());
    roster.add(`${free.name} 2`);
    roster.add(`${free.name} 03`);
    expect(chooseDemoName('demo fixture', roster)).toEqual({ ...free, name: `${free.name} 3` });
    const unused = demoCast.find(row => row.name !== free.name)!;
    roster.delete(unused.name);
    expect(chooseDemoName('demo fixture', roster)).toEqual(unused);
  });

  it('allocates every profile before any repeated name', () => {
    const taken = new Set<string>();
    for (let index = 0; index < demoCast.length; index++) {
      const profile = chooseDemoName(`session-${index}`, taken);
      expect(taken.has(profile.name)).toBe(false);
      expect(demoCast).toContain(profile);
      taken.add(profile.name);
    }
    expect(taken).toEqual(new Set(demoCast.map(row => row.name)));
  });
});
