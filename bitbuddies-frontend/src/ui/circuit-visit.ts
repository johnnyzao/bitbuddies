import { tr } from '../../../shared/i18n';
import { createWorld, type OfficePlayerPosition, type WorldOptions } from '../world';
import { VisitStore, type CircuitVisitState } from './circuit-visit-store';
import { mountUi } from './index';

export interface CircuitVisitHandle {
  update(state: CircuitVisitState): void;
  getPlayerPosition(): OfficePlayerPosition | null;
  destroy(): void;
}

export function mountCircuitVisit(initial: CircuitVisitState, options: {
  homeCanvas: HTMLCanvasElement;
  homeUi: HTMLElement;
  getWorldOptions(): WorldOptions;
  onDaylight(night: number): void;
  onLeave(): void;
}): CircuitVisitHandle {
  const { homeCanvas, homeUi } = options;
  const root = document.createElement('div');
  root.id = homeUi.id;
  root.dataset.officeVisit = '';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', tr("Read-only office visit"));

  const canvas = document.createElement('canvas');
  canvas.id = homeCanvas.id;
  canvas.tabIndex = 0;
  homeCanvas.replaceWith(canvas);
  homeUi.replaceWith(root);

  let latest = initial;
  let destroyed = false;
  const store = new VisitStore();
  store.update(initial);
  const world = createWorld(canvas, store, { onDaylight: options.onDaylight });
  world.setOptions(options.getWorldOptions());
  world.setOfficePlayer({ name: initial.visitorName, onReceptionExit: options.onLeave });
  world.setRemoteVisitors(initial.interiorPeers ?? []);
  const unmount = mountUi(root, world, {
    kind: 'visit',
    store,
    visit: {
      get officeName() { return latest.officeName || latest.officeId; },
      get visitorName() { return latest.visitorName; },
      focusVisitor: world.focusVisitor,
      onLeave: options.onLeave,
    },
  });
  canvas.focus({ preventScroll: true });

  return {
    update(state) {
      if (destroyed || state.officeId !== initial.officeId) return;
      latest = state;
      store.update(state);
      world.setRemoteVisitors(state.interiorPeers ?? []);
    },
    getPlayerPosition: () => destroyed ? null : world.getOfficePlayerPosition(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unmount();
      world.destroy();
      canvas.replaceWith(homeCanvas);
      root.replaceWith(homeUi);
    },
  };
}
