import './circuit-visit.css';
import type { AppearanceParts } from '../../../shared/appearance';
import { hash32 } from '../../../shared/hash';
import { tr } from '../../../shared/i18n';
import type {
  ActivityKind, AgentInfo, AgentKind, AgentStatus, OfficeSnapshot, Provider, RoomInfo,
} from '../../../shared/types';
import {
  getCircuitPlayerAppearance, subscribeCircuitPlayerAppearance,
} from '../art/character/circuit-player';
import { drawProfilePortraitFrame } from '../art/office-portraits';
import type { OfficeStore } from '../net/store';
import {
  createWorld, type DaylightMode, type OfficePlayerPosition, type RemoteInteriorPeer, type WorldOptions,
} from '../world';
import { brandMark } from './brand';
import { h, iconButton } from './dom';
import { ICONS } from './icons';
import { wordmark } from './widgets';

export interface CircuitVisitRoom {
  name: string;
  slot?: number;
  seed?: number;
}

export interface CircuitVisitAgent {
  room: number;
  name: string;
  status: Exclude<AgentStatus, 'offline'>;
  kind?: AgentKind;
  provider?: Provider;
  look?: 'f' | 'm';
  seed?: number;
  appearanceSeed?: number;
  parts?: AppearanceParts;
  activityKind?: ActivityKind;
}

export interface CircuitVisitState {
  officeId: string;
  officeName: string;
  visitorName: string;
  interior?: {
    rooms: CircuitVisitRoom[];
    agents?: CircuitVisitAgent[];
  };
  interiorPeers?: RemoteInteriorPeer[];
}

interface VisitAgentMeta {
  id: string;
  name: string;
  status: Exclude<AgentStatus, 'offline'>;
  provider?: Provider;
  roomId: string;
  roomName: string;
  activityKind?: ActivityKind;
}

const AVATAR_FOCUS_ICON =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">'
  + '<circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/>'
  + '</svg>';

function statusLabel(status: Exclude<AgentStatus, 'offline'>): string {
  switch (status) {
    case 'working': return tr("Working");
    case 'waiting': return tr("Waiting");
    case 'idle': return tr("Idle");
    case 'shell': return tr("Running command");
    case 'done': return tr("Done");
  }
}

function providerLabel(provider?: Provider): string {
  switch (provider) {
    case 'claude': return 'Claude';
    case 'codex': return 'Codex';
    case 'antigravity': return 'Antigravity';
    default: return '';
  }
}

function activityLabel(kind: ActivityKind): string {
  switch (kind) {
    case 'prompt': return tr("Prompt");
    case 'think': return tr("Thinking");
    case 'respond': return tr("Responding");
    case 'read': return tr("Reading");
    case 'search': return tr("Searching");
    case 'edit': return tr("Editing");
    case 'write': return tr("Writing");
    case 'run': return tr("Running");
    case 'test': return tr("Testing");
    case 'git': return 'Git';
    case 'web': return tr("Browsing web");
    case 'browser': return tr("Browser");
    case 'plan': return tr("Planning");
    case 'delegate': return tr("Delegating");
    case 'communicate': return tr("Communicating");
    case 'ask': return tr("Asking");
    case 'mcp': return 'MCP';
    case 'skill': return tr("Skill");
    case 'wait': return tr("Waiting");
    case 'error': return tr("Error");
    case 'compact': return tr("Compacting");
    case 'done': return tr("Done");
    case 'other': return tr("Working");
  }
}

function daylightLabel(mode: DaylightMode): string {
  switch (mode) {
    case 'day': return tr("Day");
    case 'night': return tr("Night");
    default: return tr("Auto");
  }
}

function nextDaylight(mode: DaylightMode): DaylightMode {
  if (mode === 'auto') return 'day';
  if (mode === 'day') return 'night';
  return 'auto';
}

function portraitCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  return c;
}

/** Convert a sanitized Circuit visit interior into an OfficeSnapshot for the real office renderer. */
export function visitToOfficeSnapshot(
  state: CircuitVisitState,
  now = Date.now(),
  rev = 1,
): { snapshot: OfficeSnapshot; agentsById: Map<string, VisitAgentMeta> } {
  const rawRooms = state.interior?.rooms ?? [];
  const rooms: RoomInfo[] = rawRooms.map((room, index) => ({
    id: `visit:${state.officeId}:room:${index}`,
    name: room.name,
    path: '',
    slot: room.slot ?? index,
    seed: room.seed ?? hash32(`${state.officeId}:room:${index}:${room.name}`),
    createdAt: now,
  }));

  const occurrences = new Map<string, number>();
  const agentsById = new Map<string, VisitAgentMeta>();
  const agents: AgentInfo[] = [];

  for (const agent of state.interior?.agents ?? []) {
    const room = rooms[agent.room];
    if (!room) continue;
    const seed = agent.seed ?? hash32(`${state.officeId}:${agent.room}:${agent.name}`);
    const baseKey = `${agent.room}:${seed}:${agent.name}`;
    const occ = occurrences.get(baseKey) ?? 0;
    occurrences.set(baseKey, occ + 1);
    const id = `visit:${state.officeId}:agent:${agent.room}:${seed}:${occ}`;
    const look = agent.look ?? ((seed & 1) ? 'f' : 'm');
    agents.push({
      id,
      kind: agent.kind ?? 'main',
      ...(agent.provider ? { provider: agent.provider } : {}),
      roomId: room.id,
      name: agent.name,
      look,
      role: '',
      sessionId: id,
      account: '',
      status: agent.status,
      ...(agent.activityKind ? {
        activity: {
          id: `${id}:activity`,
          kind: agent.activityKind,
          icon: '',
          text: activityLabel(agent.activityKind),
          at: now,
        },
      } : {}),
      recent: [],
      tasks: [],
      startedAt: now,
      lastEventAt: now,
      statusSince: now,
      stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
      seed,
      ...(agent.appearanceSeed !== undefined ? { appearanceSeed: agent.appearanceSeed } : {}),
      ...(agent.parts && Object.keys(agent.parts).length ? { parts: agent.parts } : {}),
    });
    agentsById.set(id, {
      id,
      name: agent.name,
      status: agent.status,
      provider: agent.provider,
      roomId: room.id,
      roomName: room.name,
      activityKind: agent.activityKind,
    });
  }

  return {
    snapshot: {
      rev,
      serverTime: now,
      rooms,
      agents,
      accounts: [],
      meta: {
        demo: false,
        sources: [],
        startedAt: now,
        version: 'circuit-visit',
      },
    },
    agentsById,
  };
}

class VisitSnapshotStore {
  readonly mock = false;
  snapshot: OfficeSnapshot | null = null;
  private readonly listeners = new Set<(snap: OfficeSnapshot) => void>();

  on(event: 'snapshot', cb: (snap: OfficeSnapshot) => void): () => void {
    if (event !== 'snapshot') return () => {};
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }

  push(snap: OfficeSnapshot): void {
    this.snapshot = snap;
    for (const cb of this.listeners) cb(snap);
  }
}

export interface CircuitVisitHandle {
  update(state: CircuitVisitState): void;
  getPlayerPosition(): OfficePlayerPosition | null;
  destroy(): void;
}

export function mountCircuitVisit(
  initial: CircuitVisitState,
  options: { getWorldOptions(): WorldOptions; onLeave(): void },
): CircuitVisitHandle {
  const root = document.createElement('section');
  root.id = 'bitbuddies-circuit-visit';
  root.className = 'ui-root layout-on-call circuit-visit';
  root.setAttribute('aria-label', tr("Read-only office visit"));

  const canvas = document.createElement('canvas');
  canvas.className = 'circuit-visit__canvas';
  canvas.tabIndex = 0;

  const visitStore = new VisitSnapshotStore();
  let agentsById = new Map<string, VisitAgentMeta>();
  let latestRooms: RoomInfo[] = [];
  let latestPeers: RemoteInteriorPeer[] = [];
  let selectedAgentId: string | null = null;
  let rosterOpen = false;
  let profileOpen = false;
  let rev = 0;
  let destroyed = false;

  const initialWorldOptions = options.getWorldOptions();
  let visitDaylight: DaylightMode = initialWorldOptions.daylight ?? 'auto';

  const world = createWorld(canvas, visitStore as unknown as OfficeStore);
  world.setOptions({ ...initialWorldOptions, daylight: visitDaylight });

  // Top bar (exact same composition & classes as TopBar in the normal office)
  const dotEl = h('span', { class: 'circuit-visit__dot', attrs: { 'aria-hidden': 'true' } });
  const visitTextEl = h('span', { class: 'circuit-visit__visit-text' });
  const countersEl = h('span', { class: 'circuit-visit__counters' });
  const statusEl = h('div', { class: 'ui-topbar__status' }, dotEl, visitTextEl, countersEl);

  const left = h(
    'div',
    { class: 'ui-panel ui-topbar__left' },
    h('div', { class: 'ui-brand' }, brandMark(32), h('div', { class: 'ui-brand__text' }, wordmark(), statusEl)),
  );

  // Centered camera controls (exact same .ui-panel.ui-btn-group.on-call-camera)
  const daylightBtn = h('button', {
    type: 'button',
    class: 'ui-icon-btn circuit-visit__daylight',
    on: {
      click: () => {
        visitDaylight = nextDaylight(visitDaylight);
        world.setOptions({ daylight: visitDaylight, dayNight: visitDaylight === 'auto' });
        syncDaylightBtn();
      },
    },
  });
  const syncDaylightBtn = () => {
    const label = daylightLabel(visitDaylight);
    daylightBtn.textContent = label;
    const title = tr("Day/Night: {0}", [label]);
    daylightBtn.title = title;
    daylightBtn.setAttribute('aria-label', title);
  };
  syncDaylightBtn();

  const viewGroup = h(
    'div',
    { class: 'ui-panel ui-btn-group on-call-camera', role: 'group', attrs: { 'aria-label': tr("Camera") } },
    iconButton(ICONS.overview, tr("Center view (O)"), () => world.overview()),
    iconButton(AVATAR_FOCUS_ICON, tr("Center on my avatar (C)"), () => world.focusVisitor()),
    iconButton(ICONS.zoomOut, tr("Zoom out (−)"), () => world.zoomBy(1 / 1.25)),
    iconButton(ICONS.zoomIn, tr("Zoom in (+)"), () => world.zoomBy(1.25)),
    daylightBtn,
  );

  // Right-side profile menu (exact same .on-call-menu as the normal office)
  const triggerPortrait = portraitCanvas();
  const headerPortrait = portraitCanvas();
  const renderPortraits = () => {
    const appearance = getCircuitPlayerAppearance();
    drawProfilePortraitFrame(triggerPortrait, appearance, 0);
    drawProfilePortraitFrame(headerPortrait, appearance, 0);
  };
  renderPortraits();
  const offAppearance = subscribeCircuitPlayerAppearance(renderPortraits);

  const profileNameEl = h('strong', { class: 'on-call-profile__name', text: initial.visitorName || tr("Visitor") });
  const setProfileOpen = (open: boolean) => {
    profileOpen = open;
    profileBody.hidden = !open;
    profileTrigger.setAttribute('aria-expanded', String(open));
  };

  const leaveItem = h('button', {
    type: 'button',
    class: 'circuit-visit__menu-item',
    on: {
      click: () => {
        setProfileOpen(false);
        options.onLeave();
      },
    },
  });
  const leaveIcon = h('span', { attrs: { 'aria-hidden': 'true' } });
  leaveIcon.innerHTML = ICONS.circuitReturn;
  leaveItem.append(leaveIcon, h('span', { text: tr("Return to street") }));

  const wardrobeItem = h('button', {
    type: 'button',
    class: 'circuit-visit__menu-item',
    on: {
      click: () => {
        setProfileOpen(false);
        window.dispatchEvent(new CustomEvent('bitbuddies:open-wardrobe'));
      },
    },
  });
  wardrobeItem.append(h('span', { text: tr("Wardrobe") }));

  const profileBody = h(
    'div',
    { class: 'ui-panel on-call-menu__body', attrs: { id: 'circuit-visit-profile-menu' } },
    h(
      'div',
      { class: 'on-call-profile__account' },
      headerPortrait,
      h('div', { class: 'on-call-profile__identity' }, profileNameEl, h('small', { text: tr("Circuit account") })),
    ),
    wardrobeItem,
    leaveItem,
  );
  profileBody.hidden = true;

  const profileTrigger = h('button', {
    type: 'button',
    class: 'ui-panel ui-icon-btn on-call-menu__trigger',
    attrs: {
      'aria-label': tr("Profile menu"),
      'aria-controls': profileBody.id,
      'aria-expanded': 'false',
    },
    on: { click: () => setProfileOpen(!profileOpen) },
  }, triggerPortrait);

  const profileMenu = h('div', { class: 'on-call-menu' }, profileTrigger, profileBody);

  const onPointerDown = (event: PointerEvent) => {
    if (profileOpen && !profileMenu.contains(event.target as Node)) setProfileOpen(false);
  };
  document.addEventListener('pointerdown', onPointerDown);

  const topbar = h(
    'header',
    { class: 'ui-topbar', role: 'banner' },
    left,
    h('div', { class: 'ui-topbar__right' }, viewGroup, profileMenu),
  );

  // Bottom-left collapsible Rooms & Agents launch (same as .on-call-launches / .on-call-launch)
  const rosterPanel = h('section', {
    class: 'ui-panel circuit-visit__roster',
    attrs: { id: 'circuit-visit-roster', 'aria-label': tr("Office rooms and agents") },
  });
  rosterPanel.hidden = true;

  const rosterCountEl = h('span', { class: 'on-call-count' });
  const rosterToggle = iconButton(ICONS.sidebar, tr("Office rooms and agents"), () => {
    rosterOpen = !rosterOpen;
    rosterPanel.hidden = !rosterOpen;
    rosterToggle.setAttribute('aria-expanded', String(rosterOpen));
  }, 'ui-panel on-call-launch');
  rosterToggle.setAttribute('aria-controls', rosterPanel.id);
  rosterToggle.setAttribute('aria-expanded', 'false');
  rosterToggle.append(h('strong', { text: tr("Rooms") }), rosterCountEl);

  const launches = h('div', { class: 'on-call-launches' }, rosterPanel, rosterToggle);

  // Bottom-right minimal read-only agent card (styled with .ui-panel)
  const cardName = h('h2', { class: 'circuit-visit__card-name' });
  const cardClose = h('button', {
    type: 'button',
    class: 'circuit-visit__card-close',
    text: '×',
    attrs: { 'aria-label': tr("Close") },
    on: {
      click: () => {
        selectedAgentId = null;
        world.select(null);
        renderCard();
      },
    },
  });
  const cardMeta = h('dl', { class: 'circuit-visit__card-meta' });
  const card = h(
    'aside',
    { class: 'ui-panel circuit-visit__card', attrs: { 'aria-label': tr("Agent details") } },
    h('div', { class: 'circuit-visit__card-head' }, cardName, cardClose),
    cardMeta,
  );
  card.hidden = true;

  root.append(canvas, topbar, launches, card);
  document.body.append(root);

  const renderCard = () => {
    const meta = selectedAgentId ? agentsById.get(selectedAgentId) : undefined;
    if (!meta) {
      card.hidden = true;
      return;
    }
    cardName.textContent = meta.name;
    const rows: [string, string][] = [
      [tr("Status"), statusLabel(meta.status)],
      [tr("Room"), meta.roomName],
    ];
    const provider = providerLabel(meta.provider);
    if (provider) rows.push([tr("Provider"), provider]);
    if (meta.activityKind) rows.push([tr("Activity"), activityLabel(meta.activityKind)]);
    cardMeta.replaceChildren(...rows.flatMap(([label, value]) => [
      h('dt', { text: label }),
      h('dd', { text: value }),
    ]));
    card.hidden = false;
  };

  const renderRoster = () => {
    const allAgents = [...agentsById.values()];
    const workingCount = allAgents.filter(a => a.status === 'working' || a.status === 'shell').length;
    countersEl.textContent = tr("{0} rooms · {1} agents", [latestRooms.length, allAgents.length]);
    rosterCountEl.textContent = workingCount > 0 ? String(workingCount) : String(latestRooms.length);

    const sections: HTMLElement[] = [];

    const roomsSection = h('div', { class: 'circuit-visit__roster-section' },
      h('h3', { class: 'circuit-visit__roster-heading', text: tr("Rooms") }),
    );

    if (!latestRooms.length) {
      roomsSection.append(h('p', { class: 'circuit-visit__roster-empty', text: tr("No active rooms") }));
    } else {
      const list = h('ul', { class: 'circuit-visit__roster-list' });
      for (const room of latestRooms) {
        const roomAgents = allAgents.filter(a => a.roomId === room.id);
        const btn = h('button', {
          type: 'button',
          class: 'circuit-visit__roster-item',
          on: {
            click: () => {
              world.focusRoom(room.id);
              canvas.focus({ preventScroll: true });
            },
          },
        }, h('span', { text: room.name }), h('span', { class: 'circuit-visit__roster-status', text: roomAgents.length ? String(roomAgents.length) : '' }));
        list.append(h('li', {}, btn));

        for (const agent of roomAgents) {
          const agentBtn = h('button', {
            type: 'button',
            class: 'circuit-visit__roster-item circuit-visit__roster-item--agent',
            on: {
              click: () => {
                world.select({ type: 'agent', id: agent.id }, { focus: true });
                canvas.focus({ preventScroll: true });
              },
            },
          }, h('span', { text: agent.name }), h('span', { class: 'circuit-visit__roster-status', text: statusLabel(agent.status) }));
          list.append(h('li', {}, agentBtn));
        }
      }
      roomsSection.append(list);
    }
    sections.push(roomsSection);

    if (latestPeers.length) {
      const list = h('ul', { class: 'circuit-visit__roster-list' });
      for (const peer of latestPeers) {
        const btn = h('button', {
          type: 'button',
          class: 'circuit-visit__roster-item',
          on: {
            click: () => {
              world.focusAgent(`visita:peer:${peer.id}`, { follow: true });
              canvas.focus({ preventScroll: true });
            },
          },
        }, h('span', { text: peer.name || peer.id }), h('span', { class: 'circuit-visit__roster-status', text: peer.owner ? tr("Owner") : tr("Visitor") }));
        list.append(h('li', {}, btn));
      }
      sections.push(h('div', { class: 'circuit-visit__roster-section' },
        h('h3', { class: 'circuit-visit__roster-heading', text: tr("Also here") }),
        list,
      ));
    }

    rosterPanel.replaceChildren(...sections);
  };

  const offSelect = world.onSelect((sel) => {
    selectedAgentId = sel?.type === 'agent' ? sel.id : null;
    renderCard();
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (destroyed || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (profileOpen) {
        setProfileOpen(false);
      } else if (selectedAgentId) {
        selectedAgentId = null;
        world.select(null);
        renderCard();
      } else if (rosterOpen) {
        rosterOpen = false;
        rosterPanel.hidden = true;
        rosterToggle.setAttribute('aria-expanded', 'false');
      } else {
        options.onLeave();
      }
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'o') {
      event.preventDefault();
      world.overview();
    } else if (key === 'c') {
      event.preventDefault();
      world.focusVisitor();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      world.zoomBy(1.25);
    } else if (event.key === '-') {
      event.preventDefault();
      world.zoomBy(1 / 1.25);
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  const update = (state: CircuitVisitState) => {
    if (destroyed) return;
    const owner = state.officeName || state.officeId;
    if (state.visitorName) profileNameEl.textContent = state.visitorName;
    const rooms = state.interior?.rooms ?? [];
    const hasLive = Array.isArray(state.interior?.agents);
    dotEl.dataset.live = String(hasLive && rooms.length > 0);
    const liveCopy = !rooms.length
      ? tr("No active rooms")
      : hasLive
        ? tr("Live activity")
        : tr("Last office state · no live activity");
    visitTextEl.textContent = `${tr("Visiting {0}", [owner])} · ${liveCopy}`;
    const converted = visitToOfficeSnapshot(state, Date.now(), ++rev);
    latestRooms = converted.snapshot.rooms;
    latestPeers = state.interiorPeers ?? [];
    agentsById = converted.agentsById;
    visitStore.push(converted.snapshot);
    world.setRemoteVisitors(latestPeers);
    renderRoster();
    renderCard();
  };

  update(initial);
  world.setOfficePlayer({
    name: initial.visitorName,
    onReceptionExit: () => options.onLeave(),
  });
  canvas.focus({ preventScroll: true });

  return {
    update,
    getPlayerPosition: () => world.getOfficePlayerPosition(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown);
      offAppearance();
      offSelect();
      world.setRemoteVisitors([]);
      world.setOfficePlayer(null);
      world.destroy();
      root.remove();
    },
  };
}
