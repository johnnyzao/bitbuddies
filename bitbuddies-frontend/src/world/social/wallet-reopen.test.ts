import { expect, it } from 'vitest';
import { type StorageLike, START_COINS, TASK_REWARD, Wallets } from './wallet';

it('keeps task receipts and both sides of a match when the office is reopened', () => {
  const saved = new Map<string, string>();
  const storage: StorageLike = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => { saved.set(key, value); },
  };
  const at = Date.UTC(2026, 11, 3, 10);
  const winner = { id: 'm:amber', name: 'Amber', kind: 'main' as const, tasks: [] };
  const partner = { id: 's:jade', name: 'Jade', kind: 'sub' as const, tasks: [] };
  const original = new Wallets(storage);
  for (const agent of [winner, partner, { ...winner, id: 'world:archived' }]) original.observe(agent, at);
  const withTask = { ...winner, tasks: [{ id: 'sign', title: 'Review sign', status: 'completed' }] };
  expect(original.observe(withTask, at + 7)).toBe(TASK_REWARD);
  expect(original.transfer(partner.id, winner.id, 3, 'game', 'Office game', at + 8)).toBe(3);
  original.recordMatch(winner.id, partner.id);
  original.save(at + 9);

  const reopened = new Wallets(storage);
  expect(reopened.observe(withTask, at + 10)).toBe(0);
  expect(reopened.get(winner.id)).toMatchObject({
    coins: START_COINS.main + TASK_REWARD + 3, earned: START_COINS.main + TASK_REWARD,
    wins: 1, vs: { [partner.id]: [1, 0] },
  });
  expect(reopened.get(partner.id)).toMatchObject({
    coins: START_COINS.sub - 3, losses: 1, vs: { [winner.id]: [0, 1] },
  });
  expect(reopened.get('world:archived')).toBeUndefined();
  expect(reopened.get(winner.id)?.ledger.map(entry => entry.at)).toEqual([at + 8, at + 7, at]);
});
