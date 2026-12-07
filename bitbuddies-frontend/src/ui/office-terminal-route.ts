import type { AgentInfo } from '../../../shared/types';
import type { StartingCodexChat, TerminalRouter } from './context';

type Agent = Pick<AgentInfo, 'kind' | 'provider' | 'acp'>;

/** A terminal we can observe but cannot attach an interactive window to. */
const external = (agent: Agent | undefined) => agent?.provider === 'antigravity' && !agent.acp;
type Interactive = {
  readonly isOpen: boolean; readonly agentId: string | null; readonly enabled: boolean;
  readonly antigravityAvailable: boolean;
  ptyOf(id: string): unknown;
  openAgent(id: string): void;
  close(): void;
  newSession(cwd: string, account?: string): Promise<void>;
  newAntigravity(project: string): Promise<void>;
  showAntigravity(terminal: string): void;
  attachJob(agentId: string): Promise<void>;
};
type Transcript = {
  readonly isOpen: boolean; readonly agentId: string | null;
  open(id: string, opener?: HTMLElement | null): void;
  openStartingCodex(launch: StartingCodexChat, opener?: HTMLElement): void;
  finishStartingCodex(launchId: string, agentId: string): boolean;
  close(): void;
};
type OfficeTerminal = {
  agent(id: string): Agent | undefined;
  advertised(): boolean;
  replaying(): boolean;
  permitted(): boolean;
  announce(reason: 'blocked' | 'unselected' | 'absent'): void;
};

/** Choose the window for a request without bypassing the access rules in either window. */
export class OfficeTerminalRoute implements TerminalRouter {
  constructor(private readonly office: OfficeTerminal, private readonly interactiveWindow: Interactive, private readonly transcript: Transcript) {}

  get openAgentId(): string | null {
    return this.interactiveWindow.isOpen ? this.interactiveWindow.agentId : this.transcript.agentId;
  }

  get available(): boolean { return this.interactiveEnabled || this.antigravityAvailable || this.readOnlyOffered(); }
  get interactiveEnabled(): boolean { return this.interactiveWindow.enabled; }
  get antigravityAvailable(): boolean { return this.interactiveWindow.antigravityAvailable; }
  interactive(id: string): boolean { return !!this.interactiveWindow.ptyOf(id); }
  newSession(cwd: string, account?: string): Promise<void> { return this.interactiveWindow.newSession(cwd, account); }
  newAntigravity(project: string): Promise<void> { return this.interactiveWindow.newAntigravity(project); }
  showAntigravity(terminal: string): void { this.interactiveWindow.showAntigravity(terminal); }
  attachJob(agentId: string): Promise<void> { return this.interactiveWindow.attachJob(agentId); }

  private readOnlyOffered(): boolean { return this.office.advertised() && !this.office.replaying(); }

  openStartingCodex(launch: StartingCodexChat, beforeOpen: () => void, opener?: HTMLElement): boolean {
    if (!this.readOnlyOffered() || !this.office.permitted()) return false;
    beforeOpen();
    this.interactiveWindow.close();
    this.transcript.openStartingCodex(launch, opener);
    return true;
  }

  finishStartingCodex(launchId: string, agentId: string): boolean {
    if (!this.readOnlyOffered() || !this.office.permitted() || this.interactiveWindow.isOpen) return false;
    return this.transcript.finishStartingCodex(launchId, agentId);
  }

  open(id: string, opener?: HTMLElement | null): void {
    const agent = this.office.agent(id);
    if (this.interactive(id) || (this.interactiveEnabled && agent?.kind === 'main' && !agent.acp && !external(agent) && !this.readOnlyOffered())) {
      this.interactiveWindow.openAgent(id);
    } else {
      this.interactiveWindow.close();
      this.transcript.open(id, opener);
    }
  }

  toggle(id: string, opener?: HTMLElement | null): void {
    if (this.openAgentId !== id) { this.open(id, opener); return; }
    this.interactiveWindow.close();
    this.transcript.close();
  }

  keyboard(id: string | null): void {
    const agent = id === null ? undefined : this.office.agent(id);
    if (id !== null && (this.interactive(id) || (this.interactiveEnabled && agent?.kind === 'main' && !external(agent)))) {
      this.toggle(id);
      return;
    }
    if (id === null && this.interactiveWindow.isOpen) { this.interactiveWindow.close(); return; }
    if (this.transcript.isOpen && (id === null || this.transcript.agentId === id)) { this.transcript.close(); return; }
    if (id === null) this.office.announce('unselected');
    else if (!this.office.advertised() || !this.office.permitted()) this.office.announce('blocked');
    else if (!agent) this.office.announce('absent');
    else this.transcript.open(id);
  }
}
