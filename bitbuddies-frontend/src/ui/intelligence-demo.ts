import cast from '../../../shared/bitbuddies-human-cast.json';
import { MAX_INTELLIGENCE_AGENTS, type IntelligenceCharacter, type IntelligenceEvent, type IntelligencePick,
  type IntelligenceRun, type IntelligenceState } from '../../../shared/intelligence';
import { tr } from '../../../shared/i18n';
import type { ChatModelCatalog } from './chat-model-controls';
import type { UiContext } from './context';

export function demoIntelligenceState(ctx: UiContext, run: IntelligenceRun | null): IntelligenceState {
  const active = (ctx.store.snapshot?.agents ?? []).filter(a => a.status !== 'offline' && a.status !== 'done');
  const blocked = new Set(active.flatMap(a => [a.seed, a.appearanceSeed, a.name.toLowerCase()]));
  return {
    capacity: MAX_INTELLIGENCE_AGENTS, projects: ctx.store.snapshot?.rooms.map(r => r.name) ?? [],
    engines: ['codex', 'claude', 'antigravity'], run,
    characters: (cast as IntelligenceCharacter[]).filter(c => !blocked.has(c.seed) && !blocked.has(c.name.toLowerCase())),
  };
}

/** Explicit demo mode never calls a session launch or message endpoint. */
export class IntelligenceDemo {
  run: IntelligenceRun | null = null;
  private timers: number[] = [];
  private pending = 0;

  constructor(private readonly publish: (run: IntelligenceRun | null) => void, signal?: AbortSignal) {
    signal?.addEventListener('abort', () => this.clear(), { once: true });
  }

  models(engine: IntelligencePick['engine']): ChatModelCatalog {
    const levels = engine === 'codex' ? ['low', 'medium', 'high', 'xhigh', 'ultra'] : ['low', 'medium', 'high'];
    const model = 'mock-' + engine;
    return { models: [{ id: model, label: tr('Simulation'), levels }], model, default: 'medium' };
  }

  submit(project: string, roster: IntelligencePick[], leader: number | undefined, text: string): IntelligenceRun {
    if (!this.run) {
      const id = 'mock-intelligence-' + crypto.randomUUID();
      this.run = {
        id, project, busy: false, failed: false, revision: 0, events: [],
        leader: roster.findIndex(r => r.character.seed === leader),
        members: roster.map((r, seat) => ({ ...r, seat, agentId: `${id}:${seat}`, phase: 'reserved' })),
      };
    }
    const run = this.run;
    run.events.push({ from: null, to: run.leader, kind: 'chat', text, id: ++run.revision, at: Date.now() });
    if (run.busy) {
      run.queued = ++this.pending;
    } else this.round(run);
    return run;
  }

  private round(run: IntelligenceRun): void {
    run.busy = true;
    const say = (from: number, to: number | null, kind: IntelligenceEvent['kind'], text: string) => {
      run.events.push({ from, to, kind, text, id: ++run.revision, at: Date.now() });
    };
    const later = (ms: number, update: () => void) => {
      this.timers.push(window.setTimeout(() => {
        update();
        this.publish(run);
      }, ms));
    };
    run.members.forEach((member, index) => {
      later(330 + index * 190, () => {
        member.phase = 'working';
        if (index !== run.leader) say(run.leader, index, 'team', tr('Check one part of the request and report what you find.'));
      });
      later(8000 + index * 550, () => {
        member.phase = 'ready';
        if (index !== run.leader) say(index, run.leader, 'team', tr('My part is ready for review.'));
      });
    });
    later(8600 + run.members.length * 570, () => {
      run.busy = false;
      say(run.leader, null, 'chat', tr('The table has finished this simulated round.'));
      if (this.pending) {
        run.queued = --this.pending;
        this.round(run);
      }
    });
  }

  clear(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    this.pending = 0;
    this.run = null;
    this.publish(null);
  }
}
