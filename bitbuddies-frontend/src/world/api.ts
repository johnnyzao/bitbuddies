// Interface between the canvas office and the browser UI.
import type { IntelligenceRun } from '../../../shared/intelligence';
import type { OfficeDotView } from '../net/office-dot';

/** The focused office item, or null when the user has cleared the selection. */
export type Selection = { type: 'agent'; id: string } | { type: 'room'; id: string } | null;

/** Preferences supplied by the UI. Older stored preferences may omit newer fields. */
export interface WorldOptions {

  showNames: boolean;

  /** Controls which activity bubbles are painted on the canvas. */
  bubbles: 'all' | 'important' | 'none';

  liveliness: 'calm' | 'normal' | 'lively';

  followSelected: boolean;

  dayNight: boolean;

  /** Forces day or night when set to a fixed mode. */
  daylight?: DaylightMode;

  theme?: OfficeTheme;

  /** @deprecated The selection orbit is always animated in BitBuddies. */
  selectionMotion?: 'system' | 'animated' | 'still';
}

/** A concrete set of decorations chosen before painting the office. */
export type SeasonalTheme = 'none' | 'christmas' | 'halloween';
export type OfficeTheme = 'auto' | SeasonalTheme;

const officeSeasons = [
  { theme: 'halloween', start: 1001, end: 1031 },
  { theme: 'christmas', start: 1101, end: 1226 },
] as const;

/** Resolve the current decoration set using the viewer’s local calendar. */
export function seasonalThemeFor(theme: OfficeTheme | undefined, date: Date): SeasonalTheme {
  if (theme && theme !== 'auto') return theme;
  const day = (date.getMonth() + 1) * 100 + date.getDate();
  return officeSeasons.find(season => day >= season.start && day <= season.end)?.theme ?? 'none';
}

/** Automatic local time or a fixed day or night scene. */
export type DaylightMode = 'auto' | 'day' | 'night';

/** Canvas events that the browser can play using the user’s sound preferences. */
export type SoundCueKind = 'keys' | 'elevator' | 'pingpong' | 'table' | 'arcade';

/** One positional sound request from the office. Normalize level and pan before mixing. */
export interface SoundCue {
  kind: SoundCueKind;

  /** Relative volume from zero to one. */
  gain: number;

  /** Stereo position from minus one on the left to one on the right. */
  pan: number;

  /** Number of keystrokes, when the cue represents typing. */
  count?: number;
}

/** Operations and subscriptions used by the UI to control the canvas. */
export interface WorldApi {

  /** Change the active item. The focus option also moves the camera. */
  select(sel: Selection, opts?: { focus?: boolean }): void;
  getSelection(): Selection;

  onSelect(cb: (sel: Selection) => void): () => void;

  onHover(cb: (agentId: string | null) => void): () => void;

  onAgentNotice?(cb: (agentId: string) => void): () => void;
  getOfficeDot?(): OfficeDotView | null;
  onOfficeDotChange?(callback: () => void): () => void;
  focusAgent(id: string, opts?: { follow?: boolean }): void;
  focusRoom(id: string): void;
  setIntelligence?(run: IntelligenceRun | null): void;

  overview(): void;
  zoomBy(factor: number): void;
  getOptions(): WorldOptions;
  setOptions(o: Partial<WorldOptions>): void;

  /** Returns the visible label anchor in viewport coordinates, or null. */
  screenPositionOf(agentId: string): { x: number; y: number } | null;

  /** Allows the camera to frame the office around open panels. */
  setViewInsets?(insets: Partial<ViewInsets>): void;

  /** Returns the current social projection for the requested agent. */
  social?(agentId: string): AgentSocial | null;

  /** Reports a room context action and its pointer location. */
  onRoomContextMenu?(cb: (roomId: string, at: { x: number; y: number }) => void): () => void;

  onSocialEvent?(cb: (e: SocialEvent) => void): () => void;

  /** Switch to a replay clock or pass null to return live. The canvas rebuilds when the playback context changes. */
  setPlayback?(p: WorldPlayback | null): void;

  onSound?(cb: (cue: SoundCue) => void): () => void;

  /** Stops drawing and clears hover positions. Resuming catches up to the relevant live or replay time first. */
  setSuspended?(suspended: boolean): void;
  destroy(): void;
}

/** Clock values supplied by the replay controls. */
export interface WorldPlayback {

  /** Replay timestamp in milliseconds since the Unix epoch. */
  clock(): number;

  /** Animation speed relative to normal time. Zero pauses playback. */
  scale(): number;
}

/** The social and wallet view shown for an agent in the office. */
export interface AgentSocial {
  traits: { emoji: string; label: string; desc: string }[];

  catchphrase: string;

  coins: number;

  earned: number;
  wins: number;
  losses: number;

  /** Relationships with agents currently available to the office, with an optional win/loss record. */
  bonds: { id: string; name: string; kind: 'amizade' | 'rivalidade'; record: [number, number] | null }[];

  doing: string | null;

  /** Wallet movements, newest first. */
  ledger: { at: number; delta: number; icon: string; text: string }[];
}

/** A social result that can appear in the activity feed. */
export interface SocialEvent {
  id: string;
  at: number;
  icon: string;

  agentId: string;

  text: string;

  place: string;
}

/** Insets in CSS pixels that reserve screen space for the surrounding UI. */
export interface ViewInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const DEFAULT_WORLD_OPTIONS: WorldOptions = {
  showNames: true,
  bubbles: 'important',
  liveliness: 'normal',
  followSelected: false,
  dayNight: true,
  theme: 'auto',
};
