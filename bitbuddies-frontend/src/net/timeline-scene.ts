import type { Activity, OfficeSnapshot } from '../../../shared/types';
import {
  applyChanges, emptyFrame, frameOf, toAccountInfo, toActivity, toAgentInfo, toRoomInfo,
  type TimelineAgent, type TimelineRecord,
} from '../../../shared/timeline';

export interface ReplayView { includeDemo: boolean }
export const DEFAULT_INTERVAL = 5 * 60_000;
export const grace = (every: number): number => every * 1.5 + 60_000;

const RECENT_LIMIT = 8;
const include = (view: ReplayView, demo?: true): boolean => view.includeDemo || !demo;
type SceneSnapshot = Pick<OfficeSnapshot, 'rooms' | 'agents' | 'accounts'> & { demo: boolean };

/** Projects the compatible record stream without knowing how it was fetched or indexed. */
export class RecordingScene {
  private frame = emptyFrame();
  private activity = new Map<string, Activity[]>();
  interval = DEFAULT_INTERVAL;

  reset(): void {
    this.frame = emptyFrame();
    this.activity.clear();
    this.interval = DEFAULT_INTERVAL;
  }

  apply(record: TimelineRecord): void {
    if (record.t === 'end') return;
    if (record.t === 'k') {
      this.frame = frameOf(record);
      this.interval = record.every;
      this.activity = new Map([...this.activity].filter(([id]) => this.frame.agents.has(id)));
      for (const agent of record.agents) this.addActivity(agent);
      return;
    }
    applyChanges(this.frame, record);
    for (const [id, patch] of record.agents ?? []) {
      if (patch === null) this.activity.delete(id);
      else if (patch.activity) this.addActivity(this.frame.agents.get(id));
    }
  }

  private addActivity(agent?: TimelineAgent): void {
    if (!agent?.activity) return;
    const event = toActivity(agent.id, agent.activity);
    let recent = this.activity.get(agent.id);
    if (!recent) this.activity.set(agent.id, recent = []);
    if (recent.at(-1)?.id === event.id) return;
    recent.push(event);
    if (recent.length > RECENT_LIMIT) recent.shift();
  }

  snapshot(at: number, view: ReplayView, off: boolean): SceneSnapshot {
    const snapshot: SceneSnapshot = { rooms: [], agents: [], accounts: [], demo: false };
    for (const account of this.frame.accounts.values()) {
      if (include(view, account.demo)) snapshot.accounts.push(toAccountInfo(account, at));
    }
    if (off) return snapshot;
    for (const row of this.frame.agents.values()) {
      if (!include(view, row.demo)) continue;
      if (row.demo) snapshot.demo = true;
      snapshot.agents.push(toAgentInfo(row, this.activity.get(row.id)));
    }
    for (const row of this.frame.rooms.values()) {
      if (include(view, row.demo)) snapshot.rooms.push(toRoomInfo(row));
    }
    snapshot.rooms.sort((a, b) => a.slot - b.slot);
    return snapshot;
  }
}
