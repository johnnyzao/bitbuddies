import type { HeldItem, Pose } from '../../art/api';
import type { Character } from '../sim/character';
import { active, players, TARGET, winChance, type Gathering, type Member } from './gathering';
import * as lines from './lines';
import { personaFor } from './persona';

type Booth = {
  actor: (member: Member) => Character | undefined;
  pose: (member: Member, pose: Pose, held: HeldItem, ms: number) => void;
  say: (actor: Character, text: string) => void;
  finish: (winner: Member, loser: Member) => void;
};

function playersAtTable(group: Gathering, now: number): [Member, Member] | undefined {
  const [first, second] = players(group);
  if (first && second) return [first, second];
  group.phase = 'final';
  group.until = now + 1000;
}

function awardPoint(group: Gathering, booth: Booth, contestants: [Member, Member]) {
  const weight = (member: Member) => {
    const actor = booth.actor(member);
    return actor ? personaFor(actor.info.seed).skill : 0.5;
  };
  const firstScores = group.rng() < winChance(weight(contestants[0]), weight(contestants[1]));
  const winnerAt = firstScores ? 0 : 1;
  const loserAt = 1 - winnerAt;
  return {
    winner: contestants[winnerAt], loser: contestants[loserAt],
    advantage: ++group.score[winnerAt], opposing: group.score[loserAt],
  };
}

const spectators = (group: Gathering) => active(group).filter(member => member.role === 'watcher');
const lapse = (group: Gathering, minimum: number, spread: number) => minimum + spread * group.rng();

function spectatorReaction(group: Gathering, booth: Booth, attempt: number, vocal: number, poseMs: number,
  favourite: () => Character | undefined, remarks: lines.Pool): void {
  for (const watcher of spectators(group)) {
    if (group.rng() >= attempt) continue;
    booth.pose(watcher, 'cheer', 'none', poseMs);
    const speaker = booth.actor(watcher);
    const supported = favourite();
    if (speaker && supported && group.rng() < vocal) {
      booth.say(speaker, lines.pick(remarks, group.rng, { name: supported.info.name }));
    }
  }
}

/** Match progression records scores separately from the transient social cues. */
export function updateOfficeMatch(group: Gathering, booth: Booth, now: number): void {
  const contestants = playersAtTable(group, now);
  if (!contestants) return;
  const game = group.kind;
  const ready = game === 'pingpong' || now >= group.until;
  if (!ready) {
    group.nextAt = now + lapse(group, 2000, 1400);
    const actor = booth.actor(contestants[group.step++ % 2]);
    if (actor && group.rng() < 0.75) booth.say(actor, lines.pick(lines.GAME.trash, group.rng, {}, group.lastLine));
    spectatorReaction(group, booth, 0.35, 0.6, 1300,
      () => booth.actor(contestants[Math.floor(group.rng() * 2)]), lines.GAME.cheer);
    return;
  }

  if (game === 'pingpong') group.nextAt = now + lapse(group, 2200, 1600);
  const { winner, loser, advantage, opposing } = awardPoint(group, booth, contestants);
  const target = TARGET[game] ?? (game === 'pingpong' ? 5 : 1);
  if ((game === 'pingpong' ? advantage : Math.max(advantage, opposing)) >= target) {
    booth.finish(winner, loser);
    return;
  }

  const caller = booth.actor(winner);
  if (game === 'pingpong') {
    if (caller && group.rng() < 0.6) {
      const call = group.rng() < 0.5 ? advantage + ' × ' + opposing + ' 🏓'
        : lines.pick(lines.PINGPONG.point, group.rng, {}, group.lastLine);
      booth.say(caller, call);
    }
    spectatorReaction(group, booth, 0.4, 0.4, 1200, () => caller, lines.PINGPONG.cheer);
  } else {
    const held = game === 'videogame' ? 'controller' : 'none';
    booth.pose(winner, 'cheer', held, 1500);
    booth.pose(loser, 'sulk', held, 1500);
    if (caller) booth.say(caller, lines.pick(lines.GAME.round, group.rng));
    group.until = now + 1500 + lapse(group, 7000, 3000);
    group.nextAt = now + 1900;
  }
}
