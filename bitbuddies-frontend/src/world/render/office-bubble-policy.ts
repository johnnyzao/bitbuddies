import { tr } from '../../../../shared/i18n';
import type { WorldOptions } from '../api';
import { COL_W, CORRIDOR_Y, SOUTH_Y } from '../constants';
import type { Character } from '../sim/character';
import { shellAgeKey, shellBubbleAlpha, shellBubbleText, unitHash } from '../sim/shell';

type BubbleMode = WorldOptions['bubbles'];
type Focus = 'selected' | 'hovered' | 'ambient';
export type BubbleTone = 'info' | 'alert' | 'deliver' | 'shell' | 'say';
export interface BubbleContent {
  icon: string;
  text: string;
  tone: BubbleTone;
  prio: number;
  alpha: number;
  changedAt: number;
}

const recentDuration = 4000;
const noticeOpacity = (now: number, start: number, end: number, rise: number, fall: number) =>
  Math.min(1, (now - start) / rise, (end - now) / fall);
const focusPriority: Record<Focus, number> = { selected: 80, hovered: 75, ambient: 0 };
const requestPrefix = /^(?:needs you|precisa de você):?\s*/i;

export function waitBubbleText(input: string | undefined): string {
  const reason = input?.trim().replace(requestPrefix, '');
  if (!reason) return tr('Answer in terminal');
  return reason.charAt(0).toUpperCase() + reason.slice(1);
}

export function sayIcon(text: string): string {
  return text.match(/\p{Extended_Pictographic}\uFE0F?/u)?.[0] ?? '💬';
}

interface BubbleContext {
  actor: Character;
  mode: BubbleMode;
  now: number;
  focus: Focus;
}

function requestBubble({ actor, now }: BubbleContext): BubbleContent | undefined {
  if (actor.mode !== 'wait') return;
  const prompt = waitBubbleText(actor.info.waitingFor);
  return { tone: 'alert', icon: '✋', text: prompt, prio: 100, changedAt: requestTime(actor, now), alpha: 1 };
}

const requestTime = (actor: Character, now: number) => {
  const at = actor.info.permission?.createdAt ?? actor.info.statusSince;
  return Number.isFinite(at) ? at : now - 280;
};

export function isOfficeQuestion(actor: Character) {
  const permission = actor.info.permission;
  return permission ? ['AskUserQuestion', 'request_user_input', 'ask_question'].includes(permission.tool) || Boolean(permission.questions?.length)
    : actor.info.activity?.kind === 'ask';
}

/** Leave the actionable status glyph visible even with text balloons disabled. */
export function officeStatusGlyph(actor: Character, now: number): BubbleContent | undefined {
  if (actor.mode === 'wait') return { tone: 'alert', icon: '', text: '', prio: 100, changedAt: requestTime(actor, now), alpha: 1 };
  if (actor.mode === 'shell' && actor.shellSince > 0 && !actor.leaving && (!actor.icon || actor.icon === 'zzz')) {
    return { tone: 'shell', icon: '', text: '', prio: 55, changedAt: actor.shellEnteredAt, alpha: 1 };
  }
}

function deliveryBubble({ actor, now }: BubbleContext): BubbleContent | undefined {
  const { bubbleText: text, bubbleIcon: icon, bubbleAt: start, bubbleUntil: end } = actor;
  if (!text || end <= now) return;
  return { tone: 'deliver', text, icon, changedAt: start, prio: 90, alpha: noticeOpacity(now, start, end, 150, 400) };
}

function speechBubble({ actor, now }: BubbleContext): BubbleContent | undefined {
  const { sayText: text, sayAt: start, sayUntil: end } = actor;
  if (!text || actor.leaving || end <= now) return;
  return { tone: 'say', text, icon: sayIcon(text), changedAt: start, prio: 55, alpha: noticeOpacity(now, start, end, 120, 300) };
}

function clockText(actor: Character, now: number): string {
  const elapsed = now - actor.shellSince;
  const bucket = shellAgeKey(elapsed);
  if (actor.shellText && actor.shellTextKey === bucket) return actor.shellText;
  actor.shellTextKey = bucket;
  return actor.shellText = shellBubbleText(actor.shellLabel, elapsed);
}

function terminalBubble({ actor, mode, now, focus }: BubbleContext): BubbleContent | undefined {
  if (actor.mode !== 'shell' || actor.shellSince <= 0 || actor.leaving) return;
  const entered = actor.shellEnteredAt;
  const activityAt = actor.activityChangedAt;
  const freshReport = activityAt > entered + 500 && now < activityAt + recentDuration;
  if (freshReport && focus === 'ambient') return;

  const text = clockText(actor, now);
  const pulse = focus === 'ambient' && mode !== 'all';
  const alpha = pulse ? shellBubbleAlpha(now - entered, 9000 * unitHash(actor.info.seed, 0, 3)) : 1;
  if (alpha <= 0.01) return;
  const prio = focusPriority[focus] || (pulse ? 50 : 45);
  return { tone: 'shell', icon: '⏳', text, prio, alpha, changedAt: entered };
}

function activityBubble({ actor, mode, now, focus }: BubbleContext): BubbleContent | undefined {
  const activity = actor.info.activity;
  if (!activity || actor.leaving) return;
  const stamp = actor.activityChangedAt;
  const recent = now < stamp + recentDuration;
  let prio = focusPriority[focus];
  let alpha = 1;
  if (prio === 0) {
    if (mode === 'all' && actor.mode === 'work') prio = recent ? 50 : 30;
    else {
      if (!recent || stamp <= 0) return;
      prio = 50;
      alpha = noticeOpacity(now, stamp, stamp + recentDuration, 150, 500);
    }
  }
  const { text, icon } = activity;
  return { tone: 'info', text, icon, prio, alpha, changedAt: stamp };
}

const sources = [requestBubble, deliveryBubble, speechBubble, terminalBubble, activityBubble];

export function officeBubble(actor: Character, mode: BubbleMode, now: number, selected: boolean, hovered: boolean): BubbleContent | undefined {
  if (mode === 'none') return;
  const context = { actor, mode, now, focus: selected ? 'selected' : hovered ? 'hovered' : 'ambient' } as const;
  for (const resolve of sources) {
    const bubble = resolve(context);
    if (bubble) return bubble;
  }
}

interface QuotaEntry {
  room: string;
  prio: number;
  changedAt: number;
}

export const TINY_ZOOM = 0.6;
const overviewZoom = 1.8;
const ambientCutoff = 75;
const overviewTones = new Set<BubbleTone>(['info', 'shell', 'say']);

type ZoomBubble = Pick<BubbleContent, 'tone' | 'prio' | 'changedAt'> & {
  type: 'bubble';
  ch: Pick<Character, 'tx' | 'ty'>;
  chip: boolean;
};

/** Project the same layout into three levels of detail without hiding selected or actionable notices. */
export class OfficeBubbleDetail {
  private readonly candidates: ZoomBubble[] = [];
  private readonly ranked: QuotaEntry[] = [];

  apply(items: (ZoomBubble | { type: 'label' })[], zoom: number): void {
    if (zoom >= overviewZoom) return;
    if (zoom < TINY_ZOOM) {
      let retained = 0;
      for (const item of items) {
        if (item.type === 'bubble') {
          if (item.tone === 'say' || (item.tone === 'info' && item.prio < ambientCutoff)) continue;
          item.chip = item.tone !== 'alert';
        }
        items[retained++] = item;
      }
      items.length = retained;
      return;
    }

    for (const item of items) {
      if (item.type === 'label' || item.prio >= ambientCutoff || !overviewTones.has(item.tone)) continue;
      const { tx, ty } = item.ch;
      const section = ty < CORRIDOR_Y ? 0 : ty < SOUTH_Y ? 1 : 2;
      this.candidates.push(item);
      this.ranked.push({ room: String(Math.floor(tx / COL_W) * 3 + section), prio: item.prio, changedAt: item.changedAt });
    }
    if (this.ranked.length) {
      const text = rationBubbles(this.ranked, 1, 4);
      this.candidates.forEach((bubble, index) => { if (!text.has(index)) bubble.chip = true; });
      this.candidates.length = 0;
      this.ranked.length = 0;
    }
  }
}

export function rationBubbles(items: readonly QuotaEntry[], perRoom: number, total: number): Set<number> {
  const compare = (a: number, b: number) => items[b].prio - items[a].prio || items[b].changedAt - items[a].changedAt || a - b;
  if (perRoom <= 0 || total <= 0) return new Set();
  const shortlists = new Map<string, number[]>();
  for (const [index, item] of items.entries()) {
    const choices = shortlists.get(item.room) ?? [];
    const before = choices.findIndex(current => compare(index, current) < 0);
    if (before >= 0) choices.splice(before, 0, index);
    else if (choices.length < perRoom) choices.push(index);
    if (choices.length > perRoom) choices.pop();
    shortlists.set(item.room, choices);
  }
  return new Set([...shortlists.values()].flat().sort(compare).slice(0, total));
}
