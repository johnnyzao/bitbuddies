export interface ReplayActor {
  id: string;
  project: string;
  provider: string;
  account?: string;
  parent?: string | null;
}

interface Activity {
  time: string;
  kind: string;
  detail?: string;
  offset: number;
  part?: number;
}

interface JournalItem {
  session: ReplayActor;
  event: Activity;
  sequence: number;
  intervention?: string;
}

export interface ReplayArchive {
  ready: boolean;
  projects: { id: string; visible: boolean }[];
  recent: (ReplayActor & { activity: Activity[] })[];
  journal?: JournalItem[];
}

export interface ReplayEvent extends Activity {
  at: number;
  confirmed: boolean;
}

export interface SessionReplay {
  actor: ReplayActor;
  events: ReplayEvent[];
}

export function replaySessions(archive: ReplayArchive): SessionReplay[] {
  const visibility = new Map(archive.projects.map(project => [project.id, project.visible]));
  const sessions = new Map<string, { actor: ReplayActor; events: Map<string, ReplayEvent> }>();
  const add = (actor: ReplayActor, event: Activity, confirmed = false) => {
    const at = Date.parse(event.time);
    if (!Number.isFinite(at) || visibility.get(actor.project) === false) return;
    let session = sessions.get(actor.id);
    if (!session) {
      session = { actor, events: new Map() };
      sessions.set(actor.id, session);
    }
    session.actor = actor;
    const key = JSON.stringify([at, event.offset, event.part ?? 0]);
    if (session.events.get(key)?.confirmed && !confirmed) return;
    session.events.set(key, { ...event, at, confirmed });
  };
  for (const { session, event, intervention } of archive.journal ?? []) {
    add(session, event, Boolean(intervention));
  }
  for (const { activity, ...actor } of archive.recent) {
    for (const event of activity) add(actor, event);
  }

  return [...sessions.values()]
    .map(({ actor, events }) => ({
      actor,
      events: [...events.values()].sort((a, b) => a.at - b.at || a.offset - b.offset || (a.part ?? 0) - (b.part ?? 0)),
    }))
    .sort((a, b) => b.events.at(-1)!.at - a.events.at(-1)!.at);
}
