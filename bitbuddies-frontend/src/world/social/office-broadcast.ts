import type { Pose } from '../../art/api';
import type { Character } from '../sim/character';
import type { Gathering, Member } from './gathering';
import { pick, TV, type Pool } from './lines';
import { hasTrait, personaFor } from './persona';

type MatchMoment = { lance: number; progress: number; right: boolean; period: number; goalAt: number };
type Broadcast = {
  actor: (id: string) => Character | undefined;
  pose: (member: Member, pose: Pose, duration: number) => void;
  speak: (actor: Character, text: string) => void;
  surprised: (member: Member) => void;
  football: () => MatchMoment | null;
};
type AudienceCue = {
  words?: Pool;
  pose?: { type: Pose; duration: number };
  icon?: 'heart' | 'star';
  gasp?: boolean;
  reactFirst?: boolean;
  avoidLast?: boolean;
};
type Listener = { member: Member; actor?: Character };

function choose<T>(pool: readonly T[], rng: () => number): T | undefined {
  return pool.length === 0 ? undefined : pool[Math.floor(rng() * pool.length) % pool.length];
}

export function updateBroadcast(screen: Gathering, now: number, io: Broadcast): void {
  const set = screen.members.filter(member => !member.left)
    .map(member => ({ member, actor: io.actor(member.id) }));
  const rng = screen.rng;
  if (now >= screen.until) {
    const last = choose(set, rng)?.actor;
    if (last) io.speak(last, pick(TV.end, rng));
    screen.phase = 'final';
    screen.until = now + 1_400;
    return;
  }

  screen.nextAt = now + (3_500 + rng() * 3_000);
  const awake: Listener[] = [];
  const programmeHalf = (screen.until - screen.startAt) * 0.5;
  for (const listener of set) {
    const { member, actor } = listener;
    if (member.pose === 'sleep') continue;
    const fading = actor && hasTrait(personaFor(actor.info.seed), 'sonecas');
    if (fading && now - screen.startAt > programmeHalf) {
      member.pose = 'sleep';
      member.held = 'none';
      actor.setIcon('zzz', Math.max(1_000, screen.until - now), now);
    } else awake.push(listener);
  }
  if (!awake.length) return;
  const speaker = choose(awake, rng)?.actor;
  const intensity = rng();
  const cue = reaction(screen, now, intensity, io);
  if (!cue) return;
  const gestures = () => {
    if (!cue.pose) return;
    for (const { member } of awake) io.pose(member, cue.pose.type, cue.pose.duration);
  };
  if (cue.reactFirst) gestures();
  if (speaker && cue.words) io.speak(speaker, pick(cue.words, rng, {}, cue.avoidLast ? screen.lastLine : undefined));
  if (!cue.reactFirst) gestures();
  for (const { member, actor } of awake) {
    if (cue.gasp && actor !== speaker) io.surprised(member);
    if (cue.icon === 'heart') actor?.setIcon('heart', 1_600, now);
    else if (cue.icon === 'star' && actor && hasTrait(personaFor(actor.info.seed), 'esporte')) actor.setIcon('star', 1_600, now);
  }
}

function reaction(screen: Gathering, now: number, intensity: number, io: Broadcast): AudienceCue | undefined {
  const comment = (words: Pool): AudienceCue => ({ words, avoidLast: true });
  switch (screen.program) {
    case 'football': {
      const kick = io.football();
      const show = TV.football;
      let scored = intensity < 0.25;
      if (kick) {
        const distance = kick.goalAt - kick.progress;
        const reached = kick.progress >= kick.goalAt;
        screen.nextAt = Math.min(screen.nextAt, now + ((distance + Number(reached)) * kick.period + 150));
        scored = reached && screen.step !== kick.lance;
        if (scored) screen.step = kick.lance;
      }
      if (scored && kick?.right === false) return {
        words: show.against, pose: { type: 'sulk', duration: 1_600 }, reactFirst: true,
      };
      if (scored) return { words: show.goal, pose: { type: 'cheer', duration: 1_900 }, reactFirst: true, icon: 'star' };
      if (intensity < 0.3) return { words: show.miss, gasp: true };
      if (intensity < 0.75) return comment(show.talk);
      return;
    }
    case 'soapOpera': {
      const show = TV.soapOpera;
      if (intensity < 0.3) return { words: show.twist, gasp: true };
      if (intensity < 0.5) return { words: show.love, icon: 'heart' };
      return comment(show.talk);
    }
    default:
      return intensity < 0.45
        ? { words: TV.cartoons.funny, pose: { type: 'laugh', duration: 1_600 }, reactFirst: true }
        : comment(TV.cartoons.talk);
  }
}
