import { tr } from '../../../shared/i18n';
import type { RoomInfo } from '../../../shared/types';
import { ownerAccess } from '../net/access';
import { ProjectChangesSource, type GitSummary } from '../net/project-changes';
import type { OfficeStore } from '../net/store';
import type { createWorld } from '../world';
import type { RoomBadgePosition } from '../world/render/office-room-landmarks';
import { h, setHidden, setText } from './dom';
import { mountOfficeSurface } from './office-surface-launch';
import { ProjectChangesPanel } from './project-changes-panel';
import { projectChangesIcon } from './project-changes-icon';
import './project-changes.css';

type Badge = { button: HTMLButtonElement; count: HTMLElement; position?: RoomBadgePosition };
type RoomReview = { due: number; summary?: GitSummary };
const gitBadgeText = (changed: number, limited: boolean) => changed > 99 ? '99+' : limited ? changed + '+' : String(changed);

export function mountProjectChanges(root: HTMLElement, store: OfficeStore, world: ReturnType<typeof createWorld>): void {
  const source = new ProjectChangesSource(store.mock);
  const badges = new Map<string, Badge>();
  const visible = new Set<string>();
  const reviews = new Map<string, RoomReview>();
  const panel = new ProjectChangesPanel(source, report);
  const controller = new AbortController();
  let visibleRooms: readonly RoomBadgePosition[] = [];
  let checking = false;
  root.append(panel.el);
  world.trackRoomBadges(visible, positions => {
    visibleRooms = positions;
    const shown = new Set<string>();
    for (const pos of allowed() ? positions : []) {
      const badge = badges.get(pos.id);
      if (!badge) continue;
      if (badge.position?.x !== pos.x) badge.button.style.left = `${pos.x}px`;
      if (badge.position?.y !== pos.y) badge.button.style.top = `${pos.y}px`;
      if (badge.position?.w !== pos.w) badge.button.style.width = `${pos.w}px`;
      if (badge.position?.h !== pos.h) badge.button.style.height = `${pos.h}px`;
      badge.position = pos;
      setHidden(badge.button, false);
      shown.add(pos.id);
    }
    for (const [id, badge] of badges) if (!shown.has(id)) setHidden(badge.button, true);
  });

  function allowed(): boolean {
    return (store.mock || ownerAccess()) && !store.replaying;
  }

  function remove(id: string): void {
    visible.delete(id);
    badges.get(id)?.button.remove();
    badges.delete(id);
  }

  function report(room: RoomInfo, summary: GitSummary): void {
    if (store.room(room.id)?.path !== room.path) return;
    reviews.set(room.id, { due: Date.now() + (summary.repository ? 15_000 : 60_000), summary });
    updateBadge(room, summary);
  }

  function updateBadge(room: RoomInfo, summary: GitSummary | undefined, failed = false): void {
    if (!summary?.repository) { remove(room.id); return; }
    let badge = badges.get(room.id);
    if (!badge) {
      const count = h('span', { class: 'ui-git-badge__count', attrs: { 'aria-hidden': 'true' } });
      const button = h('button', { type: 'button', class: 'ui-git-badge', hidden: true,
        attrs: { 'aria-haspopup': 'dialog', 'data-room': room.id } }, projectChangesIcon(), count);
      button.addEventListener('click', () => {
        const latest = store.room(room.id);
        if (allowed() && latest?.path === room.path) panel.open(latest, button);
      });
      badge = { button, count };
      badges.set(room.id, badge);
      visible.add(room.id);
      mountOfficeSurface(root, button);
    }
    const { changed, ahead, truncated } = summary.status;
    const files = changed === 1 && !truncated ? tr('1 changed file') :
      tr('{0} changed files', [truncated ? changed + '+' : changed]);
    const commits = ahead === 1 ? tr('1 outgoing commit') : tr('{0} outgoing commits', [ahead ?? 0]);
    const label = room.name + ' · ' + tr('Project changes') + ' · ' + (failed ?
      tr('Git status is unavailable. Try refreshing.') : files + (ahead ? ' · ' + commits : ''));
    setText(badge.count, failed ? '—' : gitBadgeText(changed, truncated));
    badge.button.dataset.pending = String(!failed && (changed > 0 || (ahead ?? 0) > 0));
    badge.button.title = label;
    badge.button.setAttribute('aria-label', label);
  }

  async function check(): Promise<void> {
    if (checking || document.hidden || !allowed() || panel.el.open) return;
    const now = Date.now();
    const current = new Map(store.snapshot?.rooms.map(room => [room.id, room]));
    for (const id of reviews.keys()) if (!current.has(id)) { reviews.delete(id); remove(id); }
    const due = visibleRooms.flatMap(({ id }) => {
      const room = current.get(id);
      return room?.path && (reviews.get(id)?.due ?? 0) <= now ? [room] : [];
    }).sort((a, b) => (reviews.get(a.id)?.due ?? 0) - (reviews.get(b.id)?.due ?? 0)).slice(0, 2);
    if (!due.length) return;
    checking = true;
    try {
      await Promise.all(due.map(async room => {
        try {
          report(room, await source.summary(room, controller.signal));
        } catch {
          if (controller.signal.aborted || store.room(room.id)?.path !== room.path) return;
          const previous = reviews.get(room.id);
          reviews.set(room.id, { due: Date.now() + 15_000, summary: previous?.summary });
          updateBadge(room, previous?.summary, true);
        }
      }));
    } finally { checking = false; }
  }
  const timer = window.setInterval(() => void check(), 1500);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) { clearInterval(timer); controller.abort(); }
  });
}
