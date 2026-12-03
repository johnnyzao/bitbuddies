import type { HeldItem, Pose } from '../../art/api';
import type { Character } from '../sim/character';
import type { Member } from './gathering';

type Speaker = Pick<Character, 'sayText' | 'sayAt' | 'sayUntil' | 'chatEmoji' | 'chatUntil' | 'gathering'>;

/** Reactions share a place over the actor's head. A spoken line masks a new emoji. */
export function publishOfficeLine(speaker: Speaker, text: string, at: number, duration: number): void {
  Object.assign(speaker, { sayText: text, sayAt: at, sayUntil: at + duration });
  if (speaker.gathering) speaker.gathering.lastLine = text;
}

export function publishOfficeEmoji(speaker: Speaker | undefined, symbol: string, at: number): void {
  if (speaker && !(speaker.sayText && speaker.sayUntil > at)) {
    Object.assign(speaker, { chatEmoji: symbol, chatUntil: at + 1_300 });
  }
}

export function stageOfficeGesture(member: Pick<Member, 'actPose' | 'actHeld' | 'actUntil'>, pose: Pose, held: HeldItem, endsAt: number): void {
  Object.assign(member, { actPose: pose, actHeld: held, actUntil: endsAt });
}
