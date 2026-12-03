import { expect, it, vi } from 'vitest';
import type { Character } from '../sim/character';
import type { Gathering, Member } from './gathering';
import { OfficeMatchResults } from './office-match-result';

it('posts one ledger entry and one event per round, including a legitimate rematch', () => {
  const recordMatch = vi.fn();
  const transfer = vi.fn(() => 4);
  const announce = vi.fn();
  const moveCoins = vi.fn();
  const winner = { id: 'alice' } as Member;
  const loser = { id: 'bao' } as Member;
  const game = { kind: 'rps', bet: 4, rematches: 0, score: [0, 0] } as Gathering;
  const office = {
    wallets: { recordMatch, transfer },
    actor: (id: string) => ({ id, info: { name: id } }) as Character,
    moveCoins, announce, pose: vi.fn(), speak: vi.fn(),
  };
  const results = new OfficeMatchResults();
  results.book(game, winner, loser, 100, office);
  results.book(game, winner, loser, 101, office);
  expect(recordMatch).toHaveBeenCalledExactlyOnceWith('alice', 'bao');
  expect(transfer).toHaveBeenCalledTimes(1);
  expect(moveCoins).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledTimes(1);

  game.rematches = 1;
  results.book(game, loser, winner, 200, office);
  expect(recordMatch.mock.calls).toEqual([['alice', 'bao'], ['bao', 'alice']]);
  expect(announce).toHaveBeenCalledTimes(2);
});
