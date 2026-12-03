import type { MarkedDescription } from './activity';
import { maskSecrets } from './activity-redaction';
import { truncate } from './activity-caption';
import { tr } from './i18n';
import type { NoticeLevel, RoomEffect } from './types';

export type GitHubEventKind = 'pr_opened' | 'pr_merged' | 'push' | 'ci_failed' | 'ci_passed' | 'release';
export interface GitHubEvent {
  kind: GitHubEventKind;
  number?: number;
  repo?: string;
  branch?: string;
  tag?: string;
  workflow?: string;
  url?: string;
}

export const GITHUB_TOOL = 'GitHub';
export const PARTY_MS = 12_000;
export const ALARM_MS = 600_000;

const safe = (text: string, width: number) => truncate(maskSecrets(text), width);
const prName = (event: GitHubEvent, fallback: string): string =>
  event.number === undefined ? fallback : tr("PR #{0}", [event.number]);

function where(event: GitHubEvent): string | undefined {
  return event.branch ? safe(event.branch, 28)
    : event.number !== undefined ? 'PR #' + event.number
    : event.workflow ? safe(event.workflow, 28) : undefined;
}

type Context = { event: GitHubEvent; name: string; workspace: string };
type Copy = { icon: string; noticeLevel: NoticeLevel; notice: string; summary: string; detail?: string };
type Entry = {
  status?: 'party' | 'alarm' | 'recovery';
  banner?: (event: GitHubEvent) => string;
  copy: (context: Context) => Copy;
};

function pullCopy(merged: boolean, { event, name, workspace }: Context): Copy {
  const request = prName(event, tr("a PR"));
  return { icon: '🎉', noticeLevel: 'success',
    notice: merged ? tr("🎉 {1} landed in {2}, merged by {0}.", [name, request, workspace]) : tr("🎉 A new review in {2}: {0} opened {1}.", [name, request, workspace]),
    summary: merged ? tr("Merged {0}", [request]) : tr("Opened {0}", [request]),
  };
}

function checkCopy(red: boolean, { event, workspace }: Context): Copy {
  const target = where(event);
  const scope = target ? ' (' + target + ')' : '';
  const label = event.workflow && event.workflow.trim().toLowerCase() !== 'ci' ? event.workflow : target;
  const detail = [event.workflow, event.branch, event.url].filter(Boolean).join(' — ') || undefined;
  if (red) {
    return { icon: '🚨', noticeLevel: 'warn', detail,
      notice: tr("🚨 Checks need attention in {0}{1}.", [workspace, scope]),
      summary: label ? tr("CI failed: {0}", [label]) : tr("CI failed"),
    };
  }
  return { icon: '✅', noticeLevel: 'success', detail,
    notice: tr("✅ Checks cleared for {0}{1}.", [workspace, scope]),
    summary: label ? tr("CI passed: {0}", [label]) : tr("CI passed"),
  };
}

const events: Record<GitHubEventKind, Entry> = {
  pr_opened: {
    status: 'party',
    banner: event => tr("{0} opened!", [prName(event, 'PR')]),
    copy: context => pullCopy(false, context),
  },
  pr_merged: {
    status: 'party',
    banner: event => tr("{0} merged!", [prName(event, 'PR')]),
    copy: context => pullCopy(true, context),
  },
  release: {
    status: 'party',
    banner: ({ tag }) => tag ? safe(tr("{0} on the release board", [tag]), 30) : tr("Release is live!"),
    copy: ({ name, workspace, event }) => {
      const tag = event.tag && safe(event.tag, 24);
      return {
        icon: '🎉', noticeLevel: 'success',
        notice: tr("🎉 {2} has a new release. {0} published {1}.", [name, tag ? tr("release {0}", [tag]) : tr("a release"), workspace]),
        summary: tag ? tr("Published release {0}", [tag]) : tr("Published a release"),
      };
    },
  },
  push: {
    copy: ({ name, workspace, event }) => {
      const branch = event.branch && safe(event.branch, 28);
      return {
        icon: '🚀', noticeLevel: 'info',
        notice: tr("🚀 Push in {2}: {0} sent changes {1}", [name, branch ? tr("to {0} ", [branch]) : '', workspace]),
        summary: branch ? tr("Pushed commits to {0}", [branch]) : tr("Pushed commits to GitHub"),
      };
    },
  },
  ci_failed: {
    status: 'alarm',
    banner: event => {
      const scope = where(event);
      return safe(scope ? tr("CI failed ({0})", [scope]) : tr("CI failed"), 30);
    },
    copy: context => checkCopy(true, context),
  },
  ci_passed: {
    status: 'recovery',
    banner: () => tr("CI recovered. Lights back on."),
    copy: context => checkCopy(false, context),
  },
};

export const bannerOf = (event: GitHubEvent): string | undefined => events[event.kind]?.banner?.(event);

export interface GitHubEventText {
  notice: string;
  level: NoticeLevel;
  activity: MarkedDescription;
}

export function describeGitHubEvent(event: GitHubEvent, name: string, workspace: string): GitHubEventText {
  const { notice, noticeLevel, icon, summary, detail } = events[event.kind].copy({ event, name, workspace });
  const reference = detail ?? event.url ?? event.repo;
  return { notice, level: noticeLevel, activity: {
    kind: 'git', icon, text: safe(summary, 46), tool: GITHUB_TOOL,
    ...(reference && { detail: safe(reference, 300) }), ...(noticeLevel === 'warn' && { error: true }),
  } };
}

/** A priority deque per room. A temporary celebration can cover a standing alert. */
export class RoomEffects {
  private readonly rooms = new Map<string, RoomEffect[]>();

  apply(room: string, event: GitHubEvent, now: number, agentId?: string): boolean {
    const status = events[event.kind]?.status;
    const message = bannerOf(event);
    if (!status || !message) return false;

    const alarm = this.rooms.get(room)?.find(layer => layer.kind === 'alarm');
    if (status === 'recovery' && (!alarm || alarm.until <= now)) return false;
    const kind = status === 'alarm' ? 'alarm' : 'party';
    const layer: RoomEffect = {
      kind, text: message, at: now, until: now + (kind === 'alarm' ? ALARM_MS : PARTY_MS),
      ...(agentId && { agentId }),
    };
    this.rooms.set(room, status === 'party' && alarm ? [layer, alarm] : [layer]);
    return true;
  }

  get(room: string, now: number): RoomEffect | undefined {
    return this.rooms.get(room)?.find(layer => layer.until > now);
  }

  prune(now: number): boolean {
    let expired = 0;
    for (const [room, layers] of this.rooms) {
      const next = layers.filter(layer => layer.until > now);
      if (next.length === layers.length) continue;
      expired += layers.length - next.length;
      if (next.length > 0) this.rooms.set(room, next);
      else this.rooms.delete(room);
    }
    return expired > 0;
  }
}
