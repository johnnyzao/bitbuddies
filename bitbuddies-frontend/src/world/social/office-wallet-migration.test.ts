import { expect, it } from 'vitest';
import { DELIVERY_REWARD, START_COINS, STORAGE_KEY, TASK_REWARD, Wallets, type WalletAgent } from './wallet';

const opened = Date.UTC(2028, 4, 18, 12, 20);
const editor: WalletAgent = { id: 'editor-press', name: 'Faye', kind: 'main', tasks: [] };
const porter: WalletAgent = { id: 'porter-press', name: 'Jo', kind: 'sub', tasks: [] };

function memory() {
  const entries = new Map<string, string>();
  const reads: string[] = [];
  return {
    entries, reads,
    store: {
      getItem: (key: string) => { reads.push(key); return entries.get(key) ?? null; },
      setItem: (key: string, value: string) => { entries.set(key, value); },
    },
  };
}

it('opens an old local ledger without restoring retired collections or touching visitor storage', () => {
  const { entries, reads, store } = memory();
  const foreignKey = 'bitbuddies:world-wallet';
  const foreign = 'fixture retired browser value';
  entries.set(foreignKey, foreign);
  const receipt = { at: opened - 600, delta: 9, icon: '★', text: 'Opened the exhibition' };
  const record = { coins: 109, earned: 109, ledger: [receipt], createdAt: opened - 700, seenAt: opened - 100, robotCredits: ['fixture-arc'] };
  const visitor = { ...porter, id: 'world:temporary-exhibit' };
  entries.set(STORAGE_KEY, JSON.stringify({
    v: 1, wallets: { [editor.id]: record, [visitor.id]: record },
    robots: { 'fixture-arc': { agent: editor.id, at: receipt.at } },
  }));
  const book = new Wallets(store);
  expect(book.get(editor.id)).toMatchObject({ coins: 109, earned: 109, ledger: [receipt] });
  expect(book.get(visitor.id)).toBeUndefined();
  book.ensure(visitor, opened);
  expect(book.transfer(visitor.id, editor.id, 10, '★', 'test match', opened)).toBe(0);
  book.credit(editor.id, 3, '★', 'Reprint', opened);
  book.save(opened + 10);
  expect(reads).toEqual([STORAGE_KEY]);
  expect(entries.get(foreignKey)).toBe(foreign);
  const saved = JSON.parse(entries.get(STORAGE_KEY)!);
  expect(saved.robots).toBeUndefined();
  expect(saved.wallets[editor.id].robotCredits).toBeUndefined();
  expect(new Wallets(store).get(visitor.id)).toBeUndefined();
  expect(new Wallets(store).get(editor.id)).toMatchObject({ coins: 112, ledger: [{ text: 'Reprint' }, receipt] });
});

it('credits previous work silently, paying again only for a new task identity', () => {
  const book = new Wallets(null);
  const draft = { id: 'press-task', title: 'Choose paper', status: 'completed' };
  const arrival = { ...editor, tasks: [draft, { id: 'color', title: 'Choose ink', status: 'pending' }] };
  expect(book.observe(arrival, opened)).toBe(0);
  expect(book.coins(editor.id)).toBe(START_COINS.main + TASK_REWARD);
  expect(book.observe(arrival, opened + 14)).toBe(0);
  const revision = { ...arrival, tasks: [{ ...draft, title: 'Trim paper' }] };
  expect(book.observe(revision, opened + 30)).toBe(TASK_REWARD);
  expect(book.observe(revision, opened + 31)).toBe(0);
  expect(book.ensure(arrival, opened + 35).created).toBe(false);
  expect(book.credit(editor.id, DELIVERY_REWARD, '★', 'Press run', opened + 42)).toBe(DELIVERY_REWARD);
  expect(book.get(editor.id)?.earned).toBe(START_COINS.main + 2 * TASK_REWARD + DELIVERY_REWARD);
});

it('never overdraws a player and prunes a stale wallet when the local balance is persisted', () => {
  const { entries, store } = memory();
  const book = new Wallets(store);
  const retired = { ...porter, id: 'retired' };
  book.ensure(retired, opened - 8 * 86_400_000);
  book.ensure(editor, opened);
  book.ensure(porter, opened);
  expect(book.coins(porter.id)).toBe(START_COINS.sub);
  expect(book.transfer(porter.id, editor.id, 4_000, '★', 'the print contest', opened + 51)).toBe(START_COINS.sub);
  expect(book.transfer(porter.id, editor.id, 10, '★', 'the print contest', opened + 54)).toBe(0);
  expect(book.get(porter.id)).toMatchObject({ coins: 0, ledger: [{ text: 'Lost the print contest to Faye', delta: -START_COINS.sub }, expect.anything()] });
  expect(book.get(editor.id)?.ledger[0]).toMatchObject({ text: 'Won the print contest against Jo', delta: START_COINS.sub });
  book.save(opened + 55);
  expect(new Wallets(store).get(retired.id)).toBeUndefined();
  expect(new Wallets(store).coins(editor.id)).toBe(START_COINS.main + START_COINS.sub);
  entries.set(STORAGE_KEY, 'malformed fixture');
  expect(new Wallets(store).coins(editor.id)).toBe(0);
});
