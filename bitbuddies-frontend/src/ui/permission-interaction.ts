import type { PermissionDecision, PermissionRequestInfo } from '../../../shared/types';

type RequestState = 'open' | 'deny-draft' | 'submitting' | 'complete';
type Ticket = Readonly<{ request: string; agent: string }>;
type Channel = {
  details: (agent: string, request: string) => Promise<PermissionRequestInfo | undefined>;
  send: (request: string, decision: PermissionDecision) => Promise<string | undefined>;
};

/** Leave authority to the server and keep a late reply attached to the request that started it. */
export class PermissionInteraction {
  private ticket?: Ticket;
  private readLease?: object;
  private details?: PermissionRequestInfo;
  private state: RequestState = 'open';

  constructor(private readonly channel: Channel, private readonly mayRespond: () => boolean) {}

  bind(agent: string, request?: string): boolean {
    if ((!request && !this.ticket) || (this.ticket?.request === request && this.ticket?.agent === agent)) return false;
    this.ticket = request ? { agent, request } : undefined;
    this.readLease = undefined;
    this.details = undefined;
    this.state = 'open';
    return true;
  }

  get drafting(): boolean { return this.state === 'deny-draft'; }
  get blocked(): boolean { return !this.mayRespond() || !this.ticket || this.state === 'submitting' || this.state === 'complete'; }
  get detail(): PermissionRequestInfo | undefined { return this.mayRespond() ? this.details : undefined; }

  denyDraft(show: boolean): boolean {
    if (this.blocked) return false;
    this.state = show ? 'deny-draft' : 'open';
    return true;
  }

  readDetails(notify: () => void): void {
    const ticket = this.ticket;
    if (!ticket || !this.mayRespond()) {
      this.readLease = undefined;
      this.details = undefined;
      return;
    }
    if (this.readLease) return;
    const lease = {};
    this.readLease = lease;
    void this.channel.details(ticket.agent, ticket.request).then(detail => {
      if (this.readLease !== lease || this.ticket !== ticket || !this.mayRespond() || detail?.id !== ticket.request) return;
      this.details = detail;
      notify();
    }).catch(() => { /* An already answered request may no longer have details. */ });
  }

  submit(
    decision: PermissionDecision, networkError: () => string, pending: () => void,
  ): Promise<{ agent: string; error?: string; stillCurrent: () => boolean } | undefined> | undefined {
    const ticket = this.ticket;
    if (!ticket || this.blocked) return;
    this.state = 'submitting';
    pending();
    return this.acknowledge(ticket, decision, networkError);
  }

  private async acknowledge(ticket: Ticket, decision: PermissionDecision, networkError: () => string) {
    let error: string | undefined;
    try { error = await this.channel.send(ticket.request, decision); }
    catch { error = networkError(); }
    if (this.ticket !== ticket) return;
    this.state = error ? 'open' : 'complete';
    return { agent: ticket.agent, error, stillCurrent: () => this.ticket === ticket };
  }
}
