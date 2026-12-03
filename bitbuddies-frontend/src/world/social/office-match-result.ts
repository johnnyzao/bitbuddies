import { tr } from '../../../../shared/i18n';
import type { HeldItem, Pose } from '../../art/api';
import type { Character } from '../sim/character';
import { KINDS, type Gathering, type Member } from './gathering';
import { GAME, PINGPONG, RPS, pick } from './lines';
import { formatCoins, type Wallets } from './wallet';

const ledgerLabels = {
  rps: () => tr("at rock-paper-scissors"),
  pingpong: () => tr("at ping-pong"),
  videogame: () => tr("at video games"),
  arcade: () => tr("at the arcade"),
};

interface MatchOffice {
  wallets: Pick<Wallets, 'recordMatch' | 'transfer'>;
  actor(id: string): Character | undefined;
  pose(member: Member, pose: Pose, held: HeldItem, duration: number): void;
  speak(actor: Character, text: string): void;
  moveCoins(winner: Character, loser: Character, amount: number): void;
  announce(icon: string, agentId: string, text: string): void;
}

/** Match presentation and ledger changes share a receipt. A hand-game rematch has its own round. */
export class OfficeMatchResults {
  private readonly bookedRound = new WeakMap<Gathering, number>();

  finish(game: Gathering, winner: Member, loser: Member, now: number, office: MatchOffice): void {
    if (game.phase === 'final' || game.phase === 'ended') return;

    [game.winner, game.loser] = [winner.id, loser.id];
    const pace = game.kind === 'pingpong';
    const equipment = game.kind === 'videogame' ? 'controller' : 'none';
    const champion = office.actor(winner.id);
    const opponent = office.actor(loser.id);
    office.pose(winner, 'cheer', pace ? 'paddle' : equipment, 3_000);
    office.pose(loser, 'sulk', equipment, 3_000);
    if (champion) {
      champion.setIcon('trophy', 3_000, now);
      office.speak(champion, this.winnerLine(game));
    }
    if (opponent) game.pending.push({ id: opponent.id, at: now + 1_000, text: pick(RPS.lose, game.rng) });
    for (const seat of game.members) {
      if (seat.role !== 'watcher' || seat.left) continue;
      office.pose(seat, game.rng() < .5 ? 'cheer' : 'laugh', 'none', 1_800);
    }
    this.book(game, winner, loser, now, office);
    Object.assign(game, { phase: 'final', until: now + 3_400 });
  }

  book(game: Gathering, winner: Member, loser: Member, now: number, office: MatchOffice): void {
    const champion = office.actor(winner.id);
    const opponent = office.actor(loser.id);
    if (!champion || !opponent || this.bookedRound.get(game) === game.rematches) return;
    this.bookedRound.set(game, game.rematches);

    const label = ledgerLabels[game.kind as keyof typeof ledgerLabels]?.() ?? tr("on a bet");
    const { emoji } = KINDS[game.kind];
    const score = game.kind === 'pingpong' || game.kind === 'videogame' ? tr(" ({0}-{1})", this.score(game)) : '';
    office.wallets.recordMatch(champion.id, opponent.id);
    const amount = game.bet > 0 ? office.wallets.transfer(opponent.id, champion.id, game.bet, emoji, label, now) : 0;
    if (amount > 0) office.moveCoins(champion, opponent, amount);
    office.announce(emoji, champion.id, amount > 0
      ? tr("won {0} from {1} {2}{3}", [formatCoins(amount), opponent.info.name, label, score])
      : tr("beat {0} {1}{2}", [opponent.info.name, label, score]));
  }

  private winnerLine(game: Gathering): string {
    if (game.kind !== 'pingpong') return pick(GAME.round, game.rng);
    const [a, b] = this.score(game);
    return pick(PINGPONG.final, game.rng, { a, b });
  }

  private score({ score: [left, right] }: Gathering): [number, number] {
    return left >= right ? [left, right] : [right, left];
  }
}
