import { tr } from '../../../shared/i18n';
import type { AgentSocial } from '../world/api';
import { formatCoinDelta } from '../world/social/wallet';
import { coinIcon } from './coin';
import { h, KeyedList, setAttr, setHidden, setText, setTitle } from './dom';
import { plural, relativeTime } from './format';

type Trait = AgentSocial['traits'][number];
type Bond = AgentSocial['bonds'][number];
type Entry = AgentSocial['ledger'][number];
type LedgerCells = {
  amount: Text; badge: HTMLElement; cause: HTMLElement; time: HTMLElement;
  last?: Entry; tick?: number;
};

export function recordText(wins: number, losses: number): string {
  const record = [plural(wins, tr('win'), tr('wins')), plural(losses, tr('loss'), tr('losses'))];
  return wins || losses ? record.join(' · ') : tr('No matches yet');
}

function bondGroup(label: string, select: (id: string) => void) {
  const members = h('span', { class: 'ui-social__names' });
  const el = h('p', { class: 'ui-social__bond' }, h('span', { class: 'ui-social__bond-label', text: label }), members);
  const buttons = new KeyedList<Bond, HTMLButtonElement>(members, {
    animate: false,
    key: bond => bond.id,
    create(bond) {
      return h('button', { type: 'button', class: 'ui-social__name', on: { click: () => select(bond.id) } });
    },
    update(button, { record, name }) {
      const versus = record ? record[0] + '×' + record[1] : '';
      setText(button, versus ? name + ' (' + versus + ')' : name);
      setTitle(button, record
        ? tr('Record against {0}: {1}', [name, recordText(...record)])
        : tr('View {0}', [name]));
    },
  });
  return { el, show(bonds: readonly Bond[]) {
    buttons.sync(bonds);
    setHidden(el, bonds.length === 0);
  } };
}

export function mountSocialProfileLists(select: (id: string) => void) {
  const traits = h('div', { class: 'ui-social__traits' });
  const palette = new KeyedList<{ index: number; trait: Trait }>(traits, {
    animate: false,
    key: item => String(item.index),
    create: () => h('span', { class: 'ui-trait' }),
    update(node, { trait }) {
      setTitle(node, trait.desc);
      setText(node, [trait.emoji, trait.label].join(' '));
    },
  });
  const friends = bondGroup(tr('💛 Friendships'), select);
  const rivals = bondGroup(tr('⚔️ Rivalries'), select);
  const list = h('ol', { class: 'ui-social__ledger' });
  const statements = h('details', { class: 'ui-social__extract' }, h('summary', { text: tr('Statement') }), list);
  const cells = new WeakMap<HTMLElement, LedgerCells>();
  const ledger = new KeyedList<{ index: number; entry: Entry; clock: number }>(list, {
    animate: false,
    key: item => String(item.index),
    create() {
      const amount = document.createTextNode('');
      const badge = h('span', { class: 'ui-social__delta', role: 'group' }, coinIcon(14), amount);
      const cause = h('span', { class: 'ui-social__what' });
      const time = h('time', { class: 'ui-social__when' });
      const row = h('li', { class: 'ui-social__entry' }, badge, cause, time);
      cells.set(row, { amount, badge, cause, time });
      return row;
    },
    update(row, { entry, clock }) {
      const slot = cells.get(row)!;
      const { amount, badge, cause, time, last } = slot;
      const tick = Math.floor(clock / 30_000);
      const positive = entry.delta >= 0;
      row.classList.toggle('is-plus', positive);
      row.classList.toggle('is-minus', !positive);
      const value = formatCoinDelta(entry.delta);
      if (amount.data !== value) amount.data = value;
      setAttr(badge, 'aria-label', formatCoinDelta(entry.delta, true));
      setText(cause, [entry.icon, entry.text].join(' '));
      if (slot.tick !== tick || last?.at !== entry.at || last.delta !== entry.delta || last.text !== entry.text) {
        setText(time, relativeTime(entry.at, clock));
      }
      slot.last = entry;
      slot.tick = tick;
    },
  });

  return {
    traits, friends: friends.el, rivals: rivals.el, statements,
    update(profile: AgentSocial, now: number) {
      palette.sync(profile.traits.map((trait, index) => ({ index, trait })));
      const friendship: Bond[] = [], rivalry: Bond[] = [];
      for (const bond of profile.bonds) {
        if (bond.kind === 'amizade') friendship.push(bond);
        else if (bond.kind === 'rivalidade') rivalry.push(bond);
      }
      friends.show(friendship);
      rivals.show(rivalry);
      const entries = profile.ledger.slice(0, 6);
      ledger.sync(entries.map((entry, index) => ({ index, entry, clock: now })));
      setHidden(statements, entries.length === 0);
    },
  };
}
