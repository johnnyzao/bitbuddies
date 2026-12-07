// Interactive terminal window. Closing the window does not stop the session.
import type { PtyInfo } from '../../../shared/types';
import { access, isLoopbackHostname } from '../net/access';
import type { UiComponent, UiContext } from './context';
import { h, iconButton } from './dom';
import { ICONS } from './icons';
import { maximizeButton, Movable } from './movable';
import { attachClaudeJob, closePty, createAntigravityPty, createPty, hostTerminal, stopAgent, takeoverAgent } from './ptyapi';
import type { PtyPane } from './ptypane';
import { LazyPtyScreen, PtyWindowState } from './pty-window-state';
import { TermActions } from './termactions';
import { TermTabs } from './termtabs';
import { mountPtySessionSurface, ptySessionView } from './pty-session-view';
import { tr } from '../../../shared/i18n';

/** What the drawer and shortcuts use from the interactive terminal. */
export interface PtyControl {
  /** On feature (outside Docker, with node-pty and local access). */
  readonly enabled: boolean;
  /** Reason this feature is disabled. */
  readonly reason: string;
  /** Interactive terminal running from this agent. */
  ptyOf(agentId: string): PtyInfo | undefined;
  /** Agent opened in the window (with pty or open in another terminal). */
  readonly agentId: string | null;
  readonly isOpen: boolean;
  /** Opens the window in the agent: his pty or, if the session runs in another terminal, the offer to take over. */
  openAgent(agentId: string): void;
  close(): void;
  takeover(agentId: string): Promise<void>;
  newSession(cwd: string, account?: string): Promise<void>;
  stop(agentId: string): Promise<void>;
}

export class PtyPanel implements UiComponent, PtyControl {
  readonly el: HTMLElement;
  private readonly pane = new LazyPtyScreen<PtyPane>(async () => {
    const { PtyPane } = await import('./ptypane');
    const screen = new PtyPane(() => this.ctx.invalidate());
    this.surface.screen.append(screen.el);
    return screen;
  });
  private readonly window = new PtyWindowState();
  private readonly surface = mountPtySessionSurface();
  private actions: TermActions;
  private tabs: TermTabs;
  private movable: Movable;
  constructor(private ctx: UiContext, private readonly releaseReader: () => void) {
    this.actions = new TermActions(ctx, this, false, async () => {
      const { local } = this.window;
      if (local) await closePty(local.id);
    });
    this.tabs = new TermTabs(ctx);
    const close = iconButton(ICONS.close, tr("Hide the terminal window without stopping the session"), () => this.close(), 'ui-icon-btn--sm ui-term__close');
    const bar = h(
      'div',
      { class: 'ui-term__bar' },
      ...this.surface.tray,
      this.actions.el,
      maximizeButton(() => this.movable, () => requestAnimationFrame(() => this.pane.mounted?.refit(true))),
      close,
    );
    this.el = h('section', { class: 'ui-term ui-pty', role: 'dialog', hidden: true, attrs: { 'aria-label': tr("Terminal") } },
      bar, this.tabs.el, this.surface.screen, this.surface.away);
    // Keys typed into the terminal are Claude Code's, not the office shortcuts.
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.movable = new Movable(this.el, bar, { key: 'bitbuddies.move.term', enabled: () => !ctx.isNarrow(), onMove: () => this.pane.mounted?.refit(true) });
    this.el.addEventListener('keyup', (e) => e.stopPropagation());
  }

  get enabled(): boolean {
    return !!this.ctx.store.snapshot?.meta.pty?.enabled && !this.ctx.store.replaying;
  }

  get antigravityAvailable(): boolean {
    return !!this.ctx.store.snapshot?.meta.pty?.antigravity && !access().remote
      && isLoopbackHostname(location.hostname) && !this.ctx.store.mock && !this.ctx.store.replaying;
  }

  get reason(): string {
    if (this.ctx.store.replaying) return tr("No terminal in the timelapse");
    return this.ctx.store.snapshot?.meta.pty?.reason ?? tr("Interactive terminal off");
  }

  get isOpen(): boolean {
    return this.window.open;
  }

  get agentId(): string | null {
    return this.window.local?.agentId ?? this.window.external;
  }

  ptyOf(agentId: string): PtyInfo | undefined {
    return this.ctx.store.snapshot?.ptys?.find((p) => p.agentId === agentId && p.exitedAt === undefined
      && (!hostTerminal(p) || this.antigravityAvailable));
  }

  openAgent(agentId: string): void {
    this.window.newIntent();
    const p = this.ptyOf(agentId);
    if (p) return this.show(p);
    this.pane.mounted?.detach();
    this.window.outside(agentId);
    this.presentTarget();
  }

  close(): void {
    const open = this.window.open;
    this.window.close();
    if (!open) return;
    this.pane.mounted?.detach();
    this.el.hidden = true;
    this.ctx.invalidate();
  }

  async takeover(agentId: string): Promise<void> {
    const intent = this.window.newIntent();
    const p = await takeoverAgent(agentId);
    if (p && this.window.stillWanted(intent) && !this.ctx.store.replaying) this.show(p, true);
  }

  async newSession(cwd: string, account?: string): Promise<void> {
    const intent = this.window.newIntent();
    const p = await createPty(cwd, account);
    if (p && this.window.stillWanted(intent) && !this.ctx.store.replaying) this.show(p, true);
  }

  async newAntigravity(project: string): Promise<void> {
    if (!this.antigravityAvailable) throw new Error(tr("Antigravity terminal is not connected to the host"));
    const intent = this.window.newIntent();
    const pty = await createAntigravityPty(project);
    if (this.window.stillWanted(intent) && !this.ctx.store.replaying) this.show(pty, true);
  }

  /** Answers a Claude Code background session in a host terminal; the session keeps running. */
  async attachJob(agentId: string): Promise<void> {
    if (!this.antigravityAvailable) throw new Error(tr("Antigravity terminal is not connected to the host"));
    const intent = this.window.newIntent();
    const pty = await attachClaudeJob(agentId);
    if (this.window.stillWanted(intent) && !this.ctx.store.replaying) this.show(pty, true);
  }

  showAntigravity(id: string): void {
    if (!this.antigravityAvailable) return;
    const pty = this.ctx.store.snapshot?.ptys?.find(p => p.id === id && p.provider === 'antigravity' && p.exitedAt === undefined);
    if (!pty) return;
    this.window.newIntent();
    this.show(pty);
  }

  async stop(agentId: string): Promise<void> {
    await stopAgent(agentId);
    this.ctx.announce(tr("Session ended."));
  }

  render(): void {
    const { external, local } = this.window;
    const office = this.ctx.store.snapshot;
    if (external !== null) {
      const attached = this.ptyOf(external);
      if (attached) {
        this.show(attached);
        return;
      }
      const agent = this.ctx.agent(external);
      const project = agent ? this.ctx.store.room(agent.roomId)?.name : undefined;
      this.present(ptySessionView({ kind: 'external', agent, project }));
      return;
    }
    if (local === null) return;
    const current = office?.ptys?.find(candidate => candidate.id === local.id) ?? local;
    this.window.refresh(current);
    const agent = this.ctx.agent(current.agentId);
    if (agent && this.window.claimSelection(current.agentId)) this.ctx.select({ type: 'agent', id: agent.id });
    this.present(ptySessionView({
      kind: 'interactive', pty: current, agent,
      antigravityAvailable: !hostTerminal(current) || this.antigravityAvailable,
    }));
  }

  private present(view: ReturnType<typeof ptySessionView>): void {
    this.surface.update(this.el, view, id => this.ctx.account(id));
    this.actions.withTakeover = view.actions.takeover;
    this.actions.render(view.actions.agent, view.actions.antigravity);
    this.tabs.render(view.tab);
  }

  private presentTarget(): void {
    if (this.el.hidden) {
      this.movable.restore();
      this.el.hidden = false;
    }
    this.releaseReader();
    this.render();
    this.ctx.invalidate();
  }

  private show(p: PtyInfo, fresh = false): void {
    const binding = this.window.bind(p, fresh);
    this.presentTarget();
    void this.pane.ready().then((pane) => {
      if (!this.window.bound(binding)) return;
      pane.attach(p.id, p.provider);
      requestAnimationFrame(() => {
        if (!this.window.bound(binding)) return;
        pane.refit(true);
        pane.focus();
      });
    });
  }
}
