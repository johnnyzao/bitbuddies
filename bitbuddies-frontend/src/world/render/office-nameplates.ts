import { AGENT_BIT_SLOT, agentLabelFocus, agentLabelRect, type AgentLabelFocus } from './agent-label-bits';
import type { OfficeInk } from './office-callout-layout';
import type { Character } from '../sim/character';
import type { SpotDef } from '../layout/types';
import type { HeadInfo } from './renderer';
import { SHORT_LABEL_FONT } from '../typography';

export const NAMEPLATE_HEIGHT = 15;
export const NAMEPLATE_FONT = `12px ${SHORT_LABEL_FONT}`;
export const PLATE_MARK_FONT = `10px ${SHORT_LABEL_FONT}`;
type Account = { color: string; short: string; provider?: string };
type Frame = { x: number; y: number; w: number; h: number };
type SlotFree = (x: number, y: number, w: number, h: number) => boolean;

type HeadInView = {
  focus: AgentLabelFocus;
  mode: Character['mode'];
  kind: Character['info']['kind'];
  visiting: boolean;
};

/** Reading order is also the space-reservation order. */
export function nameplateRank({ focus, mode, kind, visiting }: HeadInView, defaultVisible: boolean): number {
  switch (focus) {
    case 'selected': return 100;
    case 'hover': return 95;
    default:
      if (visiting) return 92;
      if (mode === 'wait') return 90;
      return defaultVisible ? (kind === 'main' ? 50 : 40) : 0;
  }
}

export interface OfficeNameplate extends Frame {
  type: 'label';
  ch: Character;
  head: HeadInfo;
  prio: number;
  compact: boolean;
  focus: AgentLabelFocus;
  content: {
    account?: Account;
    nameWidth: number;
    role: string;
    roleWidth: number;
    provider: string;
    providerWidth: number;
  };
}

type Phase = { agent: string | null; hover: string | null; names: boolean; zoom: number };
type RosterMarks = { account(id: string): Account | undefined; fixture?(id: string): SpotDef | undefined };

function badgeWidth(ink: OfficeInk, caption: string): number {
  return caption === '' ? 0 : ink.width(PLATE_MARK_FONT, caption) + 7;
}

/** Nameplates only enter the collision pass if they can actually be read at the current zoom. */
export class OfficeNameplates {
  private readonly available: OfficeNameplate[] = [];
  private used = 0;

  constructor(private readonly ink: OfficeInk, private readonly office: RosterMarks) {}

  begin(): void { this.used = 0; }

  plan(ch: Character, head: HeadInfo, visiting: boolean, phase: Phase): OfficeNameplate | undefined {
    const focus = agentLabelFocus(ch.id, phase.agent, phase.hover);
    const prio = nameplateRank({ focus, mode: ch.mode, kind: ch.info.kind, visiting }, phase.names && phase.zoom >= .99);
    if (!prio) return;
    const compact = phase.zoom < 2.5;
    const slot = this.available[this.used] ??= {
      type: 'label', ch, head, focus, prio, compact, x: 0, y: 0, w: 0, h: 0,
      content: { nameWidth: 0, role: '', roleWidth: 0, provider: '', providerWidth: 0 },
    };
    this.used++;
    slot.ch = ch;
    slot.head = head;
    slot.focus = focus;
    slot.prio = prio;
    slot.compact = compact;
    return slot;
  }

  place(label: OfficeNameplate, headX: number, feetY: number, viewWidth: number, fits: SlotFree): boolean {
    const identity = label.ch.info;
    const { content, compact } = label;
    content.account = this.office.account(identity.account);
    content.nameWidth = this.ink.width(NAMEPLATE_FONT, identity.name);
    content.role = !compact && identity.kind === 'sub' ? 'SUB' : '';
    content.provider = !compact && identity.provider === 'codex' ? 'CODEX' : '';
    content.roleWidth = badgeWidth(this.ink, content.role);
    content.providerWidth = badgeWidth(this.ink, content.provider);
    let panelWidth = 10 + content.nameWidth;
    if (content.account) panelWidth += 13;
    for (const badge of [content.roleWidth, content.providerWidth]) if (badge) panelWidth += badge + 3;
    const { x, width: w } = agentLabelRect(headX, Math.round(panelWidth), viewWidth);
    const visibleW = hitWidth({ focus: label.focus, w });
    const h = NAMEPLATE_HEIGHT;
    const below = Math.round(feetY + 3);
    const rows = label.prio >= 90 ? [0, h + 4, (h + 4) * 2] : [0, h + 4];
    for (const dx of [0, -12, 12]) for (const row of rows) {
      const left = Math.max(2, Math.min(viewWidth - visibleW - 2, x + dx));
      const y = below + row;
      if (!fits(left, y, visibleW, h)) continue;
      Object.assign(label, { x: left, y, w, h });
      return true;
    }
    return false;
  }
}

export function hitWidth({ focus, w }: Pick<OfficeNameplate, 'focus' | 'w'>): number {
  return focus === 'idle' ? w - AGENT_BIT_SLOT : w;
}
