import type { createWorld, RemoteInteriorPeer } from '../world';
import type { DaylightMode } from '../world/api';
import type { mountCircuitView } from './circuit-view';
import { createCircuitTransition } from './circuit-transition';
import { mountCircuitVisit, type CircuitVisitHandle } from './circuit-visit';
import type { CircuitVisitState } from './circuit-visit-store';

type OfficeWorld = Pick<
  ReturnType<typeof createWorld>,
  'setOfficePlayer' | 'setSuspended' | 'getOptions' | 'getOfficePlayerPosition' | 'setRemoteVisitors'
>;
type MountCircuitView = typeof mountCircuitView;
type Player = { name: string };

export function mountCircuitHost(
  world: OfficeWorld, canvas: HTMLCanvasElement, uiRoot: HTMLElement,
  loadView: () => Promise<{ mountCircuitView: MountCircuitView }>,
  fallback: () => Promise<string | undefined>,
  daylight: () => DaylightMode,
  onDaylight: (night: number) => void,
) {
  const transition = createCircuitTransition();
  const params = new URLSearchParams(location.search);
  let destination: ReturnType<typeof fallback> | undefined;
  let active = false;
  let insideOwnOffice = false;
  let restoredArrival = params.get('from') === 'native-circuit';
  let animateFirstOpen = params.get('view') !== 'circuit';
  let loading: ReturnType<typeof load> | undefined;
  let view: Awaited<ReturnType<typeof load>> | undefined;
  let activeVisit: CircuitVisitHandle | undefined;
  let activeVisitOfficeId: string | undefined;
  let latestVisit: CircuitVisitState | null = null;
  let visitQueue: Promise<void> = Promise.resolve();
  let ownPresenceTimer: number | undefined;
  let ownPresenceAbort: AbortController | undefined;

  function stopOwnPresence() {
    if (ownPresenceTimer !== undefined) {
      clearTimeout(ownPresenceTimer);
      ownPresenceTimer = undefined;
    }
    ownPresenceAbort?.abort();
    ownPresenceAbort = undefined;
    world.setRemoteVisitors([]);
  }

  function startOwnPresence() {
    stopOwnPresence();
    const tick = async () => {
      if (!insideOwnOffice || active) return;
      const controller = new AbortController();
      ownPresenceAbort = controller;
      try {
        const interior = world.getOfficePlayerPosition();
        const body = interior ? { v: 1, interior } : { v: 1 };
        const response = await fetch('/api/circuit/frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]),
          cache: 'no-store',
        });
        if (!insideOwnOffice || active) return;
        if (response.status === 401) {
          stopOwnPresence();
          return;
        }
        if (response.ok) {
          const data = await response.json() as { v?: number; interiorPeers?: RemoteInteriorPeer[] };
          if (insideOwnOffice && !active) {
            world.setRemoteVisitors(data.v === 1 && Array.isArray(data.interiorPeers) && data.interiorPeers.length < 100
              ? data.interiorPeers : []);
          }
        }
      } catch {
        // Ignore transient network errors while parked in own office.
      } finally {
        if (ownPresenceAbort === controller) ownPresenceAbort = undefined;
        if (insideOwnOffice && !active) {
          ownPresenceTimer = window.setTimeout(() => { void tick(); }, 350);
        }
      }
    };
    void tick();
  }

  function applyVisit(next: CircuitVisitState | null) {
    latestVisit = next;
    if (next && activeVisit && activeVisitOfficeId === next.officeId && !transition.running) {
      activeVisit.update(next);
      return;
    }
    visitQueue = visitQueue.then(async () => {
      const target = latestVisit;
      if (!target) {
        if (!activeVisit) return;
        await transition.run('out', () => {
          activeVisit?.destroy();
          activeVisit = undefined;
          activeVisitOfficeId = undefined;
          view?.setVisiting(false);
        });
        return;
      }
      if (activeVisit && activeVisitOfficeId === target.officeId) {
        activeVisit.update(target);
        return;
      }
      await transition.run('in', () => {
        activeVisit?.destroy();
        activeVisitOfficeId = target.officeId;
        activeVisit = mountCircuitVisit(target, {
          homeCanvas: canvas,
          homeUi: uiRoot,
          onDaylight,
          getWorldOptions: () => world.getOptions(),
          onLeave: () => view?.leaveVisit(),
        });
        view?.setVisiting(true);
      });
      if (latestVisit && latestVisit.officeId === activeVisitOfficeId) {
        activeVisit?.update(latestVisit);
      } else if (!latestVisit && activeVisit) {
        await transition.run('out', () => {
          activeVisit?.destroy();
          activeVisit = undefined;
          activeVisitOfficeId = undefined;
          view?.setVisiting(false);
        });
      }
    });
  }

  async function showStreet(animate = true) {
    const street = view;
    if (!street || active || transition.running) return;
    const swap = () => {
      active = true;
      insideOwnOffice = false;
      restoredArrival = false;
      stopOwnPresence();
      world.setOfficePlayer(null);
      canvas.hidden = true;
      uiRoot.hidden = uiRoot.inert = true;
      document.documentElement.classList.add('has-native-circuit');
      world.setSuspended?.(true);
      street.show();
    };
    if (animate) await transition.run('out', swap);
    else swap();
  }

  async function showOffice(player?: Player) {
    if (!active || transition.running) return;
    await transition.run('in', () => {
      activeVisit?.destroy();
      activeVisit = undefined;
      activeVisitOfficeId = undefined;
      latestVisit = null;
      view?.hide();
      canvas.hidden = false;
      uiRoot.hidden = uiRoot.inert = false;
      document.documentElement.classList.remove('has-native-circuit');
      world.setSuspended?.(false);
      insideOwnOffice = !!player;
      restoredArrival = false;
      world.setOfficePlayer(player ? { ...player, onReceptionExit: () => { void showStreet(); } } : null);
      active = false;
      if (insideOwnOffice) startOwnPresence();
      else stopOwnPresence();
      uiRoot.dispatchEvent(new Event('office-arrival'));
      uiRoot.querySelector<HTMLButtonElement>('.on-call-menu__trigger')?.focus({ preventScroll: true });
    });
  }

  async function load() {
    const { mountCircuitView } = await loadView();
    return mountCircuitView({
      daylight,
      onOffice: showOffice,
      onVisit(visit) {
        applyVisit(visit as CircuitVisitState | null);
      },
      interiorPosition() {
        return activeVisit?.getPlayerPosition() ?? null;
      },
      onAccount(path) {
        const url = new URL(path, location.origin);
        url.searchParams.set('view', 'app');
        location.assign(url.href);
      },
    });
  }

  return {
    get active() { return active; },
    get arrivedFromStreet() { return insideOwnOffice || restoredArrival; },
    async show() {
      if (active || transition.running) return;
      if (insideOwnOffice) { await showStreet(); return; }
      const separateEntry = await (destination ??= fallback().finally(() => { destination = undefined; }));
      if (separateEntry) { location.assign(separateEntry); return; }
      view = await (loading ??= load().catch(error => { loading = undefined; throw error; }));
      const animate = animateFirstOpen;
      animateFirstOpen = true;
      await showStreet(animate);
    },
  };
}
