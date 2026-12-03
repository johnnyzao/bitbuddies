import type { createWorld } from '../world';
import type { DaylightMode } from '../world/api';
import type { mountCircuitView } from './circuit-view';
import { createCircuitTransition } from './circuit-transition';

type OfficeWorld = Pick<ReturnType<typeof createWorld>, 'setOfficePlayer' | 'setSuspended'>;
type MountCircuitView = typeof mountCircuitView;
type Player = { name: string };

export function mountCircuitHost(
  world: OfficeWorld, canvas: HTMLCanvasElement, uiRoot: HTMLElement,
  loadView: () => Promise<{ mountCircuitView: MountCircuitView }>,
  fallback: () => Promise<string | undefined>,
  daylight: () => DaylightMode,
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

  async function showStreet(animate = true) {
    const street = view;
    if (!street || active || transition.running) return;
    const swap = () => {
      active = true;
      insideOwnOffice = false;
      restoredArrival = false;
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
      view?.hide();
      canvas.hidden = false;
      uiRoot.hidden = uiRoot.inert = false;
      document.documentElement.classList.remove('has-native-circuit');
      world.setSuspended?.(false);
      insideOwnOffice = !!player;
      restoredArrival = false;
      world.setOfficePlayer(player ? { ...player, onReceptionExit: () => { void showStreet(); } } : null);
      active = false;
      uiRoot.dispatchEvent(new Event('office-arrival'));
      uiRoot.querySelector<HTMLButtonElement>('.on-call-menu__trigger')?.focus({ preventScroll: true });
    });
  }

  async function load() {
    const { mountCircuitView } = await loadView();
    return mountCircuitView({
      daylight,
      onOffice: showOffice,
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
