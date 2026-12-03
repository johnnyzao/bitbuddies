import type { AgentInfo, AgentStatus } from '../../../shared/types';
import type { ShellJobInput } from './debug';
import type { DebugScenarios } from './debug-scenarios';
import { ageDebugJobs, applyDebugJobs, debugJobs, finishDebugJobs } from './debug-shells';
import type { Sim } from './sim/sim';

type Edit = (agent: AgentInfo) => void;
type Result = NonNullable<Parameters<typeof finishDebugJobs>[3]>;

export class DebugShellConsole {
  constructor(
    private readonly sim: Sim,
    private readonly scenarios: DebugScenarios,
    private readonly now: () => number,
  ) {}

  stage(agent: AgentInfo, inputs: readonly ShellJobInput[], at: number): void {
    const clock = () => at;
    const jobs = debugJobs(inputs, () => `bdbg${this.scenarios.next().toString(36)}`, clock);
    applyDebugJobs(agent, jobs, clock);
  }

  set(id: string, inputs: readonly ShellJobInput[]): void {
    const at = this.now();
    if (this.patch(id, agent => this.stage(agent, inputs, at))) this.sim.reapply(at);
  }

  age(minutes: number, id?: string): void {
    const shift = minutes * 60_000;
    if (!shift || !Number.isFinite(shift)) return;
    const at = this.now();
    const staged = id === undefined ? new Set(this.sim.agentPatches.keys()) : new Set([id]);
    if (id === undefined) for (const agent of this.sim.injected.agents) staged.add(agent.id);
    for (const actor of staged) this.patch(actor, agent => ageDebugJobs(agent, shift));
    this.sim.reapply(at);
  }

  finish(id: string, result: Result = 'completed', opts: { all?: boolean; then?: AgentStatus } = {}): void {
    const at = this.now();
    const edited = this.patch(id, agent => {
      finishDebugJobs(agent, `dbg-act-${this.scenarios.next()}`, at, result, opts.all ?? false, opts.then ?? 'working');
    });
    if (edited) this.sim.reapply(at);
  }

  private patch(id: string, edit: Edit): boolean {
    const apply = (agent: AgentInfo) => {
      const draft = { ...agent };
      edit(draft);
      return draft;
    };
    if (this.scenarios.editInjected(id, apply)) return true;
    const before = this.sim.chars.get(id)?.info;
    if (!before) return false;
    const after = apply(before);

    // Keep an overlay of only the shell rehearsal fields. The next store report
    // still owns identity, permission, and history, even while the console is open.
    const delta = {
      ...(after.shells !== before.shells && { shells: after.shells }),
      ...(after.status !== before.status && { status: after.status }),
      ...(after.statusSince !== before.statusSince && { statusSince: after.statusSince }),
      ...(after.activity !== before.activity && { activity: after.activity }),
    };
    if (Object.keys(delta).length) this.sim.agentPatches.set(id, { ...this.sim.agentPatches.get(id), ...delta });
    return true;
  }
}
