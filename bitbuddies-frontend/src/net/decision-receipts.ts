import type { AgentInfo, PermissionDecision } from '../../../shared/types';

export type ReceiptState = 'received' | 'completed' | 'confirming' | 'terminal' | 'expired' | 'elsewhere' | 'closed' | 'unknown' | 'simulated';
type Receipt = {
  agent: string; session: string; request: string; behavior: PermissionDecision['behavior'];
  state: ReceiptState; pending: boolean; started: number; timer?: ReturnType<typeof setTimeout>;
};
type Owner = Pick<AgentInfo, 'id' | 'sessionId'>;
const delays = [1000, 2500, 5000, 10000, 15000, 20000, 30000, 30000];
const stages = new Set(['received', 'completed', 'confirming', 'terminal', 'expired', 'elsewhere', 'closed']);

// Keep only the latest local submission per session, never its answers or other content.
export class DecisionReceipts {
  private entries = new Map<string, Receipt>();
  constructor(private readonly redraw: () => void, private readonly read: (id: string) => Promise<unknown>) {}

  forAgent(agent: Owner): Readonly<Receipt> | undefined {
    const row = this.entries.get(agent.id);
    if (row && !row.pending && row.session === agent.sessionId && Date.now() - row.started < 180_000) return row;
  }

  begin(agent: Owner, request: string, behavior: Receipt['behavior']) {
    this.remove(agent.id);
    if (this.entries.size >= 32) this.remove(this.entries.keys().next().value!);
    const row: Receipt = { agent: agent.id, session: agent.sessionId, request, behavior, state: 'unknown', pending: true, started: Date.now() };
    this.entries.set(agent.id, row);
    return (state?: ReceiptState) => {
      if (this.entries.get(row.agent) !== row) return;
      if (!state) return this.remove(row.agent);
      row.pending = false;
      row.state = state;
      this.redraw();
      if (state === 'confirming' || state === 'unknown') void this.refresh(row, 0);
    };
  }

  private async refresh(row: Receipt, step: number) {
    if (this.entries.get(row.agent) !== row) return;
    let status: unknown;
    try { status = await this.read(row.request); } catch { /* A missing receipt is not a failed decision. */ }
    if (this.entries.get(row.agent) !== row) return;
    if (typeof status === 'string' && stages.has(status)) {
      row.state = status as ReceiptState;
      this.redraw();
    }
    if ((row.state === 'confirming' || row.state === 'unknown') && step < delays.length) {
      row.timer = setTimeout(() => void this.refresh(row, step + 1), delays[step]);
    }
  }

  private remove(id: string) {
    clearTimeout(this.entries.get(id)?.timer);
    this.entries.delete(id);
  }

  clear() { for (const id of this.entries.keys()) this.remove(id); }
}
