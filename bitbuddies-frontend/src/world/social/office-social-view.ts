import { intlLocale, tr } from '../../../../shared/i18n';
import type { AgentSocial, SocialEvent } from '../api';
import { CAFE_ID, LOUNGE_ID, RECEPTION_ID, RESTROOM_ID } from '../layout/core';
import type { PatioKind } from '../layout/patios';
import type { Character } from '../sim/character';
import { KINDS, type Gathering } from './gathering';
import { bondBetween, personaFor, TRAITS, type Bond } from './persona';
import { formatCoins, type WalletEntry } from './wallet';

const MAX_EVENTS = 40;
const PATIO_VIEWS: Readonly<Record<PatioKind, string>> = {
  vineyard: tr("Resting under the vines"), koi: tr("Watching the koi"), pottery: tr("Exploring the pottery workshop"),
  chess: tr("Playing chess"), observatory: tr("Looking through the telescope"),
};
const COMMON_AREAS = new Map([
  [LOUNGE_ID, tr("Lounge")], [CAFE_ID, tr("Kitchen")], [RECEPTION_ID, tr("Reception")], [RESTROOM_ID, tr("Restrooms")],
]);

function activityName(group: Gathering): string {
  if (group.patio) return group.patio.kind === 'chess' && group.members.length < 2 ? tr("Studying the chessboard") : PATIO_VIEWS[group.patio.kind];
  if (group.kind === 'review' && !group.review) return KINDS.tv.label;
  if (group.kind !== 'tv' || !group.program) return KINDS[group.kind].label;
  const programme = group.program === 'football' ? tr("soccer") : group.program === 'soapOpera' ? tr("a soap opera") : tr("cartoons");
  return tr("Caught up in {0} on the lounge screen", [programme]);
}

export function officeActivity(actor: Character, nameOf: (id: string) => string | undefined): string | null {
  const group = actor.gathering;
  if (!group || group.phase === 'ended') return null;
  const profile = KINDS[group.kind];
  const names: string[] = [];
  for (const seat of group.members) {
    if (seat.id === actor.id || seat.left) continue;
    const name = nameOf(seat.id);
    if (name) names.push(name);
  }
  const parts = [profile.emoji + ' ' + activityName(group)];
  if (names.length) parts.push(tr(" with {0}", [new Intl.ListFormat(intlLocale()).format(names)]));
  if (group.bet && profile.match) parts.push(tr(" · bet of {0}", [formatCoins(group.bet)]));
  if (group.phase === 'gather') parts.push(tr(" (on the way)"));
  return parts.join('');
}

export function officeSocialProfile(actor: Character, roster: ReadonlyMap<string, Character>, wallet: WalletEntry | undefined): AgentSocial {
  const relationships: Record<Bond, AgentSocial['bonds']> = { amizade: [], rivalidade: [] };
  for (const other of roster.values()) {
    if (other === actor || other.leaving || other.gone) continue;
    const kind = bondBetween(actor.info.seed, other.info.seed);
    if (!kind) continue;
    const tally = wallet?.vs[other.id];
    relationships[kind].push({ id: other.id, name: other.info.name, kind, record: tally ? [tally[0], tally[1]] : null });
  }
  const byName = (left: { name: string }, right: { name: string }) => left.name.localeCompare(right.name);
  const identity = personaFor(actor.info.seed);
  const { coins = 0, earned = 0, wins = 0, losses = 0, ledger = [] } = wallet ?? {};
  return {
    traits: identity.traits.map(id => {
      const { emoji, label, desc } = TRAITS[id];
      return { emoji, label, desc };
    }),
    catchphrase: identity.catchphrase, coins, earned, wins, losses,
    bonds: [...relationships.amizade.sort(byName), ...relationships.rivalidade.sort(byName)],
    doing: officeActivity(actor, id => roster.get(id)?.info.name),
    ledger: ledger.map(entry => ({ ...entry })),
  };
}

export class OfficeSocialLog {
  readonly pending: SocialEvent[] = [];
  private sequence = 0;

  publish(group: Gathering, event: Omit<SocialEvent, 'place' | 'id'>, areaOf: (spot: string) => string | undefined,
    nameOf: (room: string) => string | undefined): void {
    const seat = group.members.find(member => member.spot)?.spot;
    const area = seat ? areaOf(seat) : undefined;
    const place = (area && (COMMON_AREAS.get(area) ?? nameOf(area))) || tr("Office");
    const drop = this.pending.length - MAX_EVENTS + 1;
    if (drop > 0) this.pending.splice(0, drop);
    this.pending.push({ id: `social:${group.id}:${++this.sequence}`, ...event, place });
  }
}
