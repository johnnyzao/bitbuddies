import type { HeldItem, Pose } from '../../art/api';
import type { Character } from '../sim/character';
import type { Gathering, Member } from './gathering';
import { CHAT, pick, timeLine, TRAIT_TOPICS, type Pool } from './lines';
import { personaFor } from './persona';

type Topic = keyof typeof CHAT | 'clock' | 'greeting';
type Talk = {
  actor: (id: string) => Character | undefined;
  pose: (member: Member, pose: Pose, held: HeldItem, duration: number) => void;
  speak: (actor: Character, text: string) => void;
  glance: (member: Member, at: number) => void;
  colleague: (speaker: Character) => string | undefined;
  project: (speaker: Character) => string | undefined;
};

function close(group: Gathering, at: number): void {
  group.phase = 'final';
  group.until = at;
}

export function meetingTurn(group: Gathering, now: number, scripts: readonly Pool[], speechTime: number, talk: Talk): void {
  const attendees = group.members.filter(member => !member.left);
  if (attendees.length < 2) return close(group, now);
  const script = scripts[group.seed % scripts.length];
  const round = group.step;
  const nominal = round % attendees.length;
  const offset = Number(attendees[nominal].id === group.lastSpeaker);
  const current = attendees[(nominal + offset) % attendees.length];
  const speaker = talk.actor(current.id);
  if (!speaker) return close(group, now);
  talk.pose(current, group.kind === 'board' && round === 0 ? 'raise_hand' : 'talk', 'none', 1_700);
  talk.speak(speaker, script[round]);
  group.lastSpeaker = current.id;
  group.nextAt = now + speechTime + 250;
  group.step = round + 1;
  if (group.step === script.length) close(group, group.nextAt);
}

export function conversationTurn(group: Gathering, now: number, talk: Talk): void {
  const circle = group.members.filter(member => !member.left);
  if (circle.length < 2 || now >= group.until) return close(group, now + 900);
  const draw = group.rng;
  group.nextAt = now + (2_400 + draw() * 1_800);
  const floor = nextSpeaker(circle, group.lastSpeaker, draw, talk.actor);
  if (!floor?.actor) return;
  const { member, actor } = floor;
  const speech = subject(group, actor, now, talk);
  group.lastSpeaker = member.id;
  talk.pose(member, 'talk', member.pose === 'sit' ? member.held : 'none', 1_700);
  talk.speak(actor, speech.line);

  const audience = circle.filter(listener => listener !== member);
  const delayed = (pool: Pool, wait: number) => {
    const member = audience.length ? audience[Math.floor(draw() * audience.length) % audience.length] : undefined;
    const listener = member && talk.actor(member.id);
    if (listener) group.pending.push({ id: listener.id, at: now + wait, text: pick(pool, draw) });
  };
  switch (speech.topic) {
    case 'piadas':
      for (const listener of audience) talk.pose(listener, 'laugh', 'none', 1_600);
      delayed(CHAT.laugh, 800);
      break;
    case 'fofoca':
      for (const listener of audience) talk.glance(listener, now + 300);
      break;
    default:
      if (draw() < 0.45) delayed(CHAT.react, 1_100);
  }
  for (const listener of audience) {
    const beverage = listener.held;
    if ((beverage === 'coffee' || beverage === 'water') && draw() < 0.2) talk.pose(listener, 'drink', beverage, 1_400);
  }
}

function nextSpeaker(
  circle: readonly Member[], previous: string | null, draw: () => number, find: Talk['actor'],
): { member: Member; actor?: Character } | undefined {
  let choice: { member: Member; actor?: Character } | undefined;
  let confidence = -1;
  for (const member of circle) {
    if (member.id === previous) continue;
    const actor = find(member.id);
    const weight = (actor ? personaFor(actor.info.seed).sociability : 0.5) + draw();
    if (weight > confidence) {
      confidence = weight;
      choice = { member, actor };
    }
  }
  return choice;
}

function subject(group: Gathering, actor: Character, at: number, talk: Talk): { line: string; topic: Topic } {
  const draw = group.rng;
  const vars = { name: talk.colleague(actor), room: talk.project(actor) };
  const chance = draw();
  if (chance < 0.12) {
    const clock = timeLine(new Date(at));
    if (clock && clock !== group.lastLine) return { line: clock, topic: 'clock' };
  }
  const speaker = personaFor(actor.info.seed);
  if (chance < 0.2) return { line: speaker.catchphrase, topic: 'greeting' };
  const topics = speaker.traits.flatMap(trait => TRAIT_TOPICS[trait] ?? []);
  const candidate = topics.length > 0 && draw() < 0.65
    ? topics[Math.floor(draw() * topics.length)] : draw() < 0.6 ? 'work' : 'generic';
  const topic = candidate === 'react' || candidate === 'laugh' ? 'generic' : candidate;
  return { topic, line: pick(CHAT[topic], draw, vars, group.lastLine) };
}
