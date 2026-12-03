import type { HeldItem, Pose } from '../../art/api';
import type { Character } from '../sim/character';
import { GESTURE_ICON, pickGesture, rpsResult, type Gathering, type Member } from './gathering';
import { pick, RPS } from './lines';
import { hasTrait, personaFor } from './persona';

type GameActions = {
  actor: (id: string) => Character | undefined;
  pose: (member: Member, pose: Pose, held: HeldItem, duration: number) => void;
  speak: (actor: Character, text: string, duration?: number) => void;
  cheer: (member: Member) => void;
  settle: (winner: Member, loser: Member) => void;
  balance: (id: string) => number;
};

const reveal = 3;
const score = 4;

/** Clocked countdown, reveal and scoring for the office hand game. */
export function updateHandGame(game: Gathering, at: number, io: GameActions): void {
  const seats = game.members.filter(member => !member.left && member.role === 'player');
  const [left, right] = seats;
  if (!left || !right) return curtain(game, at + 1_000);
  const lead = io.actor(left.id);
  const rival = io.actor(right.id);
  if (!lead || !rival) return;
  const draw = game.rng;
  switch (game.step) {
    case 0:
    case 1:
    case 2:
      for (const seat of seats) io.pose(seat, 'rps', 'none', 540);
      io.speak(lead, RPS.count[game.step], 700);
      if (game.step === 0) for (const seat of seats) io.cheer(seat);
      game.step++;
      game.nextAt = at + 540;
      return;
    case reveal: {
      const gestures = [pickGesture(draw, personaFor(lead.info.seed)), pickGesture(draw, personaFor(rival.info.seed))] as const;
      game.gestures = [...gestures];
      for (const [member, actor, shot] of [[left, lead, gestures[0]], [right, rival, gestures[1]]] as const) {
        io.pose(member, 'rps', shot, 2_200);
        actor.setIcon(GESTURE_ICON[shot], 2_200, at);
      }
      game.step = score;
      game.nextAt = at + 1_500;
      return;
    }
    case score: {
      if (!game.gestures) return;
      const verdict = rpsResult(...game.gestures);
      if (!verdict) {
        game.ties++;
        for (const seat of seats) io.pose(seat, 'laugh', 'none', 1_000);
        if (game.ties >= 3) {
          io.speak(lead, pick(RPS.stalemate, draw));
          return curtain(game, at + 1_600);
        }
        io.speak((game.ties % 2 ? rival : lead), pick(RPS.tie, draw));
        again(game, at + 1_400);
        return;
      }
      if (verdict === 1) celebrate(game, at, left, lead, right, rival, io);
      else celebrate(game, at, right, rival, left, lead, io);
    }
  }
}

function curtain(game: Gathering, until: number): void {
  game.phase = 'final';
  game.until = until;
}

function again(game: Gathering, at: number): void {
  game.step = 0;
  game.nextAt = at;
}

function celebrate(game: Gathering, at: number, winner: Member, host: Character, loser: Member, guest: Character, io: GameActions) {
  const draw = game.rng;
  io.pose(winner, 'cheer', 'none', 2_600);
  io.pose(loser, 'sulk', 'none', 2_600);
  if (game.bet === 0) host.setIcon('trophy', 2_600, at);
  io.speak(host, pick(game.bet ? RPS.win : RPS.winHonor, draw));
  game.pending.push({ id: guest.id, at: at + 1_000, text: pick(RPS.lose, draw) });
  let first = true;
  for (const member of game.members) {
    if (member.left || member.role !== 'watcher') continue;
    io.pose(member, 'laugh', 'none', 1_600);
    if (!first) continue;
    first = false;
    const spectator = io.actor(member.id);
    if (spectator) game.pending.push({ id: spectator.id, at: at + 600, text: pick(RPS.watch, draw) });
  }
  io.settle(winner, loser);
  const profile = personaFor(guest.info.seed);
  const eager = hasTrait(profile, 'competicao') || hasTrait(profile, 'apostas');
  if (game.rematches === 0 && eager && draw() < 0.6 && (!game.bet || io.balance(guest.id) >= 1)) {
    game.rematches = 1;
    if (game.bet) game.bet = Math.min(game.bet, io.balance(guest.id), io.balance(host.id));
    game.pending.push({ id: guest.id, at: at + 2_200, text: pick(RPS.rematch, draw) });
    game.ties = 0;
    again(game, at + 3_400);
  } else curtain(game, at + 2_900);
}
