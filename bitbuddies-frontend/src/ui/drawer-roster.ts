import type { AgentInfo } from '../../../shared/types';
import type { OfficeViewContext } from './context';
import { h, KeyedList } from './dom';
import { createAgentRow, updateAgentRow, type AgentRowFrame } from './rows';

/** Present the members of either a project or a team using one office clock sample. */
export class DrawerRoster {
  readonly el = h('div', { class: 'ui-team' });
  private readonly rows: KeyedList<AgentRowFrame>;

  constructor(private readonly ctx: OfficeViewContext) {
    const open = (id: string) => ctx.select({ type: 'agent', id }, { focus: true });
    this.rows = new KeyedList(this.el, {
      key: frame => frame.actor.id,
      create: frame => createAgentRow(frame.actor, open, 'sm'),
      update: updateAgentRow,
    });
  }

  sync(agents: readonly AgentInfo[]): void {
    const office = this.ctx.store.snapshot?.agents;
    const time = this.ctx.now();
    this.rows.sync(agents.map(actor => ({ actor, time, office, account: this.ctx.account(actor.account) })));
  }

  clear(): void { this.rows.clear(); }
}
