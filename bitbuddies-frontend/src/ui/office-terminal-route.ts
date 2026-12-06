import type { AgentInfo } from '../../../shared/types';
import type { TerminalRouter } from './context';

type Agent = Pick<AgentInfo, 'kind' | 'provider' | 'acp'>;

/** An Antigravity session outside BitBuddies: no terminal or transcript to open here. */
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
};
type Transcript = {
  readonly isOpen: boolean; readonly agentId: string | null;
  open(id: string, opener?: HTMLElement | null): void;
  close(): void;
};
type OfficeTerminal = {
  agent(id: string): Agent | undefined;
  advertised(): boolean;
  replaying(): boolean;
  permitted(): boolean;
  announce(reason: 'external' | 'blocked' | 'unselected' | 'absent'): void;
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

  private readOnlyOffered(): boolean { return this.office.advertised() && !this.office.replaying(); }

  open(id: string, opener?: HTMLElement | null): void {
    const agent = this.office.agent(id);
    if (external(agent) && !this.interactive(id)) { this.office.announce('external'); return; }
    if (this.interactive(id) || (this.interactiveEnabled && agent?.kind === 'main' && !agent.acp && !this.readOnlyOffered())) {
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
    if (id !== null && external(agent)) {
      if (this.interactive(id)) this.toggle(id);
      else this.office.announce('external');
      return;
    }
    if (id !== null && this.interactiveEnabled && agent?.kind === 'main') { this.toggle(id); return; }
    if (id === null && this.interactiveWindow.isOpen) { this.interactiveWindow.close(); return; }
    if (this.transcript.isOpen && (id === null || this.transcript.agentId === id)) { this.transcript.close(); return; }
    if (id === null) this.office.announce('unselected');
    else if (!this.office.advertised() || !this.office.permitted()) this.office.announce('blocked');
    else if (!agent) this.office.announce('absent');
    else this.transcript.open(id);
  }
}
