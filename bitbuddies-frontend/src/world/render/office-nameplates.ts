import { AGENT_BIT_SLOT, agentLabelFocus, agentLabelRect, type AgentLabelFocus } from './agent-label-bits';
import type { OfficeInk } from './office-callout-layout';
import type { Character } from '../sim/character';
import type { SpotDef } from '../layout/types';
import type { HeadInfo } from './renderer';
import { SHORT_LABEL_FONT } from '../typography';
import { DOT_RESIDENT_ID } from '../sim/office-dot';
import type { AccountInfo, Provider } from '../../../../shared/types';

export const NAMEPLATE_HEIGHT = 15;
export const NAMEPLATE_FONT = `12px ${SHORT_LABEL_FONT}`;
export const NAMEPLATE_IDLE_FILL = 'rgba(22,26,38,0.82)';
export const NAMEPLATE_IDLE_TEXT = '#f5f7fb';
export const PLATE_MARK_FONT = `10px ${SHORT_LABEL_FONT}`;
export const NAMEPLATE_ENGINE_SIZE = 14;
export const NAMEPLATE_ENGINE_SLOT = NAMEPLATE_ENGINE_SIZE + 2;
export const NAMEPLATE_DOT_SLOT = 13;
type Frame = { x: number; y: number; w: number; h: number };
type SlotFree = (x: number, y: number, w: number, h: number) => boolean;

export function showDefaultNameplates(names: boolean, zoom: number): boolean {
  return names && zoom >= .99;
}

function nameplateFrame(x: number, w: number, feetY: number, viewWidth: number, fits: SlotFree, rows: number): Frame | undefined {
  if (w + 4 > viewWidth) return;
  const h = NAMEPLATE_HEIGHT;
  const below = Math.round(feetY + 3);
  for (const dx of [0, -12, 12]) for (let row = 0; row < rows; row++) {
    const left = Math.max(2, Math.min(viewWidth - w - 2, x + dx));
    const y = below + row * (h + 4);
    if (fits(left, y, w, h)) return { x: left, y, w, h };
  }
}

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
    engine?: Provider;
    nameWidth: number;
    role: string;
    roleWidth: number;
  };
}

type Phase = { agent: string | null; hover: string | null; names: boolean; zoom: number };
type RosterMarks = { account(id: string): Pick<AccountInfo, 'provider'> | undefined; fixture?(id: string): SpotDef | undefined };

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
    const prio = nameplateRank({ focus, mode: ch.mode, kind: ch.info.kind, visiting }, showDefaultNameplates(phase.names, phase.zoom));
    if (!prio) return;
    const compact = phase.zoom < 2.5;
    const slot = this.available[this.used] ??= {
      type: 'label', ch, head, focus, prio, compact, x: 0, y: 0, w: 0, h: 0,
      content: { nameWidth: 0, role: '', roleWidth: 0 },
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
    const account = this.office.account(identity.account);
    const isDot = identity.id === DOT_RESIDENT_ID;
    content.engine = isDot ? undefined : identity.provider ?? (account ? account.provider ?? 'claude' : undefined);
    content.nameWidth = this.ink.width(NAMEPLATE_FONT, identity.name);
    content.role = !compact && identity.kind === 'sub' ? 'SUB' : '';
    content.roleWidth = badgeWidth(this.ink, content.role);
    let panelWidth = 10 + content.nameWidth;
    if (isDot) panelWidth += NAMEPLATE_DOT_SLOT;
    else if (content.engine) panelWidth += NAMEPLATE_ENGINE_SLOT;
    if (content.roleWidth) panelWidth += content.roleWidth + 3;
    const { x, width: w } = agentLabelRect(headX, Math.round(panelWidth), viewWidth);
    const frame = nameplateFrame(x, hitWidth({ focus: label.focus, w }), feetY, viewWidth, fits, label.prio >= 90 ? 3 : 2);
    if (!frame) return false;
    Object.assign(label, frame, { w });
    return true;
  }

  placePet(name: string, footX: number, feetY: number, viewWidth: number, fits: SlotFree): Frame | undefined {
    if (footX < 0 || footX > viewWidth || feetY < 0) return;
    const w = Math.round(10 + this.ink.width(NAMEPLATE_FONT, name));
    return nameplateFrame(Math.round(footX - w / 2), w, feetY, viewWidth, fits, 2);
  }
}

export function hitWidth({ focus, w }: Pick<OfficeNameplate, 'focus' | 'w'>): number {
  return focus === 'idle' ? w - AGENT_BIT_SLOT : w;
}
