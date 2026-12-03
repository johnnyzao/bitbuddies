import { tr } from '../../../shared/i18n';
import type { OfficeSnapshot, UpdateStatus } from '../../../shared/types';
import { formatDateTime, relativeTime } from './format';

export const UPDATE_SEEN_KEY = 'bitbuddies:update-seen';
export type UpdateTone = 'new' | 'ok' | 'pending' | 'warn' | 'off';

export function versionInfo(snapshot: OfficeSnapshot | null | undefined): { version: string; updates?: UpdateStatus } | null {
  if (!snapshot) return null;
  const { version, updates } = snapshot.meta;
  if (typeof version !== 'string') return null;
  const build = version.split('.', 3);
  if (build.length !== 3 || !build.slice(0, 2).every(part => /^\d+$/.test(part)) || !/^\d/.test(build[2])) return null;
  return { version, updates };
}

export function safeGithubUrl(supplied: string | undefined): string | undefined {
  const root = 'https://github.com/';
  if (!supplied?.startsWith(root) || supplied.length === root.length || /[\s"'<>\\]/.test(supplied)) return;
  try {
    const url = new URL(supplied);
    if (url.origin === 'https://github.com' && !url.username && !url.password) return supplied;
  } catch { /* Leave invalid destinations inert. */ }
}

type ReleaseLine = { tone: UpdateTone; text: string };
const line = (tone: UpdateTone, text: string): ReleaseLine => ({ tone, text });

export function updateStatusLine(version: string, report: UpdateStatus | undefined, now: number): ReleaseLine {
  if (!report) return line('off', tr("Update checking is not enabled on this server."));
  if (report.state === 'off') {
    const help = report.repo ? tr("New version check is off (BITBUDDIES_UPDATE_CHECK=0).")
      : tr("Update checks need a GitHub repository in package.json. None is configured.");
    return line('off', help);
  }
  if (report.state === 'pending') return line('pending', tr("Checking for a new version…"));

  const { available, latest, error, checkedAt, publishedAt } = report;
  const update = available && latest;
  const since = checkedAt ? tr(" · last checked {0}", [relativeTime(checkedAt, now)]) : '';
  if (report.state === 'error') {
    return update ? line('new', tr("Version {0} is available from the saved check. The latest refresh failed: {1}.", [latest, error ?? tr("error")]))
      : line('warn', tr("Couldn't check right now: {0}{1}.", [error ?? tr("unknown error"), since]));
  }
  if (update) {
    const date = publishedAt ? tr(", released {0}", [formatDateTime(publishedAt)]) : '';
    return line('new', tr("New version available: v{0}{1}.", [latest, date]));
  }
  if (!latest) return line('ok', tr("GitHub has no published release for this repository{0}.", [since]));
  if (latest !== version) return line('ok', tr("This installation is newer than the latest published release, v{0}{1}.", [latest, since]));
  return line('ok', tr("You're on the latest version{0}.", [since]));
}

export function versionChipTitle(version: string, report: UpdateStatus | undefined, now: number): string {
  if (report?.available && report.latest) {
    return tr("New BitBuddies version: v{0} (you're on v{1}). Click to see what's new and how to update.", [report.latest, version]);
  }
  const status = updateStatusLine(version, report, now);
  return tr("BitBuddies v{0}. {1} Click for details.", [version, status.text]);
}

type ReleaseBadge =
  | { kind: 'absent' }
  | { kind: 'installed' | 'upgrade'; caption: string; description: string };

export function releaseBadge(snapshot: OfficeSnapshot | null, now: number): ReleaseBadge {
  const instance = versionInfo(snapshot);
  if (!instance) return { kind: 'absent' };
  const { version, updates } = instance;
  const description = versionChipTitle(version, updates, now);
  return updates?.available && updates.latest
    ? { kind: 'upgrade', caption: tr("New version"), description }
    : { kind: 'installed', caption: 'v' + version, description };
}

type BrowserMemo = Pick<Storage, 'getItem' | 'setItem'>;

export class ReleaseNotices {
  private readonly seen = new Set<string>();

  take(version: string, memory: BrowserMemo | null): boolean {
    if (this.seen.has(version)) return false;
    this.seen.add(version);
    try {
      if (memory?.getItem(UPDATE_SEEN_KEY) === version) return false;
      memory?.setItem(UPDATE_SEEN_KEY, version);
    } catch { /* A blocked browser still receives the notice once per page. */ }
    return true;
  }
}
