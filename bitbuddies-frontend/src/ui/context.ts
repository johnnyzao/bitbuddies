// Context shared between interface components.
import type { AccountInfo, AgentInfo } from '../../../shared/types';
import type { OfficeStore, OfficeViewStore } from '../net/store';
import type { Selection, WorldApi } from '../world/api';
import type { UiPrefs } from './prefs';
import type { ProjectIcons } from './project-icons';

export interface UiComponent {
  /** Called at most once per frame, when something has changed (snapshot, selection, watch...). */
  render(): void;
}

export type PanelName = 'sidebar' | 'feed';

export interface StartingCodexChat {
  readonly id: string;
  readonly project: string;
  readonly text: string;
  readonly at: number;
  readonly engine?: 'Claude Code';
  error?: string;
  uncertain?: boolean;
}

/**
 * A terminal window only, per agent: interactive when the session runs inside BitBuddies (pty); otherwise read
 * (with "Take it from here" to become interactive). Mounted in ui/index.ts.
 */
export interface TerminalRouter {
  /** Agent with the terminal open (either one of the two), or null. */
  readonly openAgentId: string | null;
  open(agentId: string, opener?: HTMLElement | null): void;
  openStartingCodex(launch: StartingCodexChat, beforeOpen: () => void, opener?: HTMLElement): boolean;
  finishStartingCodex(launchId: string, agentId: string): boolean;
  toggle(agentId: string, opener?: HTMLElement | null): void;
  /** This agent's terminal would be interactive. */
  interactive(agentId: string): boolean;
  /** You can open some terminal now (local access, outside the timelapse). */
  readonly available: boolean;
  /** Interactive terminal on (open new sessions, take over, close off). */
  readonly interactiveEnabled: boolean;
  readonly antigravityAvailable: boolean;
  newAntigravity(project: string): Promise<void>;
  showAntigravity(terminal: string): void;
  /** Opens a host terminal attached to this Claude Code background session. */
  attachJob(agentId: string): Promise<void>;
  /** Claude Code's new session in the folder, opened in the interactive terminal. */
  newSession(cwd: string, account?: string): Promise<void>;
}

export type HelpSection = 'usage' | 'codex';

export interface OfficeVisitUi {
  readonly officeName: string;
  readonly visitorName: string;
  onLeave(): void;
  focusVisitor(): void;
}

export type OfficeViewContext = UiContext<OfficeViewStore>;

export interface UiContext<Store extends OfficeViewStore = OfficeStore> {
  readonly store: Store;
  intelligenceRun?: import('../../../shared/intelligence').IntelligenceRun | null;
  openIntelligence?: () => void;
  readonly visit?: OfficeVisitUi;
  readonly signal?: AbortSignal;
  readonly projectIcons: ProjectIcons;
  /** Terminal window (defined after the panels exist). */
  terminals?: TerminalRouter;
  readonly world: WorldApi;
  readonly root: HTMLElement;
  readonly prefs: Readonly<UiPrefs>;
  updatePrefs(patch: Partial<UiPrefs>): void;
  /** Server clock (the difference between the local clock and the server clock) */
  now(): number;
  account(id: string): AccountInfo | undefined;
  agent(id: string): AgentInfo | undefined;
  selection(): Selection;
  /**
   * Selects in the world (UI synchronizes with onSelect ). With `focus`, the camera goes to the target within the
   * free area (outside the panels) and the focus is redone when abrem/fecham panels, until the user moves the
   * camera.
   */
  select(sel: Selection, opts?: { focus?: boolean }): void;
  /** Take the camera back to the current selection (Centralize button). */
  focusSelection(): void;
  /** UI buttons/tails camera commands (cancell the focus maintained). */
  camera(action: 'overview' | 'zoomIn' | 'zoomOut'): void;
  /** Schedule a rendering in the next frame. */
  invalidate(): void;
  /** Abre/fecha a panel (no argument: switch). */
  togglePanel(name: PanelName, open?: boolean): void;
  isPanelOpen(name: PanelName): boolean;
  /** On narrow screens, panels appear as overlay drawers. */
  isNarrow(): boolean;
  /** Announces text for screen readers. */
  announce(text: string): void;
  focusSearch(): void;
  /** Opens the help; with `section` , scrolls to it (e.g. "use" = Accounts and usage). */
  openHelp(section?: HelpSection): void;
  toggleSettings(): void;
  /** Opens the field to rename the room near the point (px window); right button in the room ( ui/roomrename.ts ). */
  renameRoom?(roomId: string, at: { x: number; y: number }): void;
  /** Opens the settings in the "About" section (in-use version and new version). */
  openAbout(): void;
  /** Abre/fecha the timelapse of the day ( ui/timelapse.ts ). */
  toggleTimelapse(): void;
  isTimelapseOpen(): boolean;
}
