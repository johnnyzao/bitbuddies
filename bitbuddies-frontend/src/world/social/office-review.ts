import type { SpotDef } from '../layout/types';
import type { Character } from '../sim/character';
import type { Gathering, Member, ReviewDelivery } from './gathering';
import { REVIEW, REVIEW_TV } from './lines';

type ReviewCast = { delivery: ReviewDelivery; host: Character; guests: Character[] };
type ReviewActions = {
  actor: (id: string) => Character | undefined;
  spot: (id: string) => SpotDef | undefined;
  point: (member: Member, duration: number) => void;
  speak: (actor: Character, text: string) => void;
  dismiss: () => void;
};

/** Accept deliveries in feed order and mark one consumed only once its screening begins. */
export class OfficeReviewQueue {
  private items = new Map<string, ReviewDelivery>();
  private shown = new Set<string>();
  private scanAt = 0;

  replace(deliveries: readonly ReviewDelivery[]): void {
    const updated = new Map<string, ReviewDelivery>();
    for (const delivery of deliveries) if (!updated.has(delivery.id)) updated.set(delivery.id, delivery);
    this.items = updated;
  }

  contains(id: string): boolean { return this.items.has(id); }
  acknowledge(id: string): void { this.shown.add(id); }
  get queued(): boolean { return this.next() !== undefined; }

  audition(now: number, groups: Iterable<Gathering>, people: () => Character[]): ReviewCast | undefined {
    if (!this.items.size || now < this.scanAt) return;
    this.scanAt = now + 1_500;
    for (const group of groups) if (group.kind === 'review' && group.phase !== 'ended') return;
    const delivery = this.next();
    if (!delivery) return;
    const cast = people();
    if (cast.length < 2) return;
    const original = cast.findIndex(actor => actor.id === delivery.agentId);
    const [host] = cast.splice(Math.max(original, 0), 1);
    return { delivery, host, guests: cast };
  }

  private next(): ReviewDelivery | undefined {
    for (const [id, delivery] of this.items) if (!this.shown.has(id)) return delivery;
  }
}

const presentationCue = [
  { voice: 'presenter', motion: 1_600, note: 'intro' },
  { voice: 'audience', motion: 0, note: 'response' },
  { voice: 'presenter', motion: 1_600, note: 'approach' },
] as const;

export function advanceOfficeReview(group: Gathering, now: number, cadence: number, actions: ReviewActions): void {
  if (!group.review) return screening(group, now, cadence, actions);
  const cue = presentationCue[group.step];
  if (!cue) return actions.dismiss();
  const visitor = group.members.find(member => !member.left && member.id !== group.host);
  const reader = cue.voice === 'audience' ? visitor : group.members.find(member => !member.left && member.id === group.host);
  const speaker = reader && actions.actor(reader.id);
  if (!reader || !speaker || !visitor) return actions.dismiss();

  const secondImage = cue.note === 'response' && group.review.delivery.images.length > 1;
  group.review.version = secondImage ? 1 : 0;
  const prompt = cue.note === 'intro' ? REVIEW.show : cue.note === 'approach' ? REVIEW.closeup : secondImage ? REVIEW.compare : REVIEW.look;
  if (cue.motion) actions.point(reader, cue.motion);
  actions.speak(speaker, prompt);
  group.step++;
  group.nextAt = now + cadence + 250;
  if (cue.note === 'approach') approachPicture(group, visitor, now, actions);
}

function screening(group: Gathering, now: number, cadence: number, actions: ReviewActions): void {
  if (!group.reviewTv || group.members.some(member => member.left)) return actions.dismiss();
  const lines = REVIEW_TV[group.reviewTv.programme];
  const sequence = [REVIEW_TV.on, ...lines, REVIEW_TV.off];
  const cue = Math.min(group.step, sequence.length - 1);
  const voice = group.members[group.step % 2];
  const speaker = voice && actions.actor(voice.id);
  if (!speaker) return actions.dismiss();
  const closing = cue === sequence.length - 1;
  if (cue === 0 || closing) actions.point(voice, 650);
  actions.speak(speaker, sequence[cue]);
  group.lastSpeaker = voice.id;
  if (closing) {
    group.phase = 'final';
    group.until = now + cadence;
  } else {
    group.step++;
    group.nextAt = now + cadence + 300;
  }
}

function approachPicture(group: Gathering, visitor: Member, now: number, actions: ReviewActions): void {
  const viewer = actions.actor(visitor.id);
  if (viewer?.step?.t !== 'gather' || !visitor.spot) return;
  const seat = actions.spot(visitor.spot);
  let mark: SpotDef | undefined;
  for (const key of group.pool) {
    const spot = actions.spot(key);
    if (spot?.kind === 'review_closeup') { mark = spot; break; }
  }
  if (!mark || !seat) return;
  group.phase = 'final';
  group.until = now + 14_000;
  viewer.step = null;
  viewer.queue.unshift(
    { t: 'exit' },
    { t: 'go', tx: mark.tx, ty: mark.ty, fx: mark.x, fy: mark.y, dir: mark.dir },
    { t: 'act', pose: 'read', ms: 1_250 },
    { t: 'go', tx: seat.tx, ty: seat.ty },
    { t: 'enter', spot: seat.id },
    { t: 'act', pose: 'sit', ms: 750 },
    { t: 'do', fn: () => { if (group.phase === 'final') group.until = 0; } },
    { t: 'gather', g: group },
  );
}
