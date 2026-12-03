import type { ConnectionState } from './store';

export interface OfficeConnection {
  mock: boolean;
  connect(): void;
  on(event: 'connection', listener: (state: ConnectionState) => void): () => void;
}

/** Load the initial browser policy before observing live data. Subsequent refreshes are serialized. */
export async function connectOffice(office: OfficeConnection, refreshPolicy: () => Promise<unknown>): Promise<void> {
  if (office.mock) { office.connect(); return; }
  let opened = false;
  let refreshing = false;
  let queued = false;
  function refreshLatest(): void {
    queued = true;
    if (refreshing) return;
    refreshing = true;
    void (async () => {
      while (queued) {
        queued = false;
        try { await refreshPolicy(); } catch { /* A temporary outage does not stop reconnection. */ }
      }
      refreshing = false;
    })();
  }
  office.on('connection', state => {
    const shouldRefresh = opened && (state === 'open' || state === 'closed');
    if (state === 'open') opened = true;
    if (shouldRefresh) refreshLatest();
  });
  try { await refreshPolicy(); } catch { /* OfficeStore can begin using the established fallback policy. */ }
  office.connect();
}
