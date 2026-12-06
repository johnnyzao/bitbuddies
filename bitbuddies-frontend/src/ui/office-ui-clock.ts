import type { ConnectionState, OfficeViewStore } from '../net/store';
import { hasRunningShells } from './model';
import { hasCodexPermission } from './provider';

const redrawCadence = { relativeLabels: 5_000, activeCountdowns: 1_000 } as const;

export class OfficeUiClock {
  private serverOffset = 0;

  constructor(private readonly systemTime: () => number) {}

  observe(serverTime: number, connection: ConnectionState, replaying: boolean): void {
    if (!replaying && connection === 'open') this.serverOffset = serverTime - this.systemTime();
  }

  now(replayTime: number | null | undefined): number {
    return replayTime ?? this.systemTime() + this.serverOffset;
  }
}

export function trackOfficeDraws(root: HTMLElement, store: OfficeViewStore, clock: OfficeUiClock, refresh: () => void, signal?: AbortSignal): void {
  const document = root.ownerDocument;
  const view = document.defaultView ?? window;
  const visible = () => !document.hidden && !root.hidden;
  const timers = [
    { duration: redrawCadence.relativeLabels, active: () => true },
    { duration: redrawCadence.activeCountdowns,
      active: () => hasRunningShells(store.snapshot) || hasCodexPermission(store.snapshot) },
  ];
  for (const { duration, active } of timers) {
    const id = view.setInterval(() => { if (visible() && active()) refresh(); }, duration);
    signal?.addEventListener('abort', () => view.clearInterval(id), { once: true });
  }
  const offSnapshot = store.on('snapshot', snapshot => {
    clock.observe(snapshot.serverTime, store.connection, store.replaying);
    refresh();
  });
  const offConnection = store.on('connection', refresh);
  signal?.addEventListener('abort', () => { offConnection(); offSnapshot(); }, { once: true });
  view.addEventListener('focus', refresh, { signal });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); }, { signal });
}
