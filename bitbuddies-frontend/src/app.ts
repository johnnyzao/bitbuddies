// The client app: store (data) -> world (canvas) -> UI (panels). Loaded by main.ts after the dictionary
// active language, because several modules call tr() when loading.
import { access, loadAccess, onHost, ownerAccess } from './net/access';
import { connectOffice } from './net/office-connection';
import { OfficeStore } from './net/store';
import { ExecutorPlant } from './net/executor-plant';
import { createWorld } from './world';
import { mountUi } from './ui';
import { createDaylightPalette, followOfficeDaylight } from './ui/daylight-palette';
import { mountMeetingBoard } from './ui/meeting-board';
import { mountProjectChanges } from './ui/project-changes';
import { circuitFallback } from './ui/circuit-entry';
import { mountCircuitHost } from './ui/circuit-host';
import { CHAT_WINDOW_NAME, OFFICE_WINDOW_NAME } from './ui/chat-window-link';
import { loadPrefs, safeLocalStorage } from './ui/prefs';
import { getLocale, tr } from '../../shared/i18n';

export function start(entryUrl?: string): void {
  // Chosen language ( shared/i18n ): screen readers and browser broker follow the lang attribute.
  document.documentElement.lang = getLocale();
  document.querySelector('meta[name="description"]')?.setAttribute(
    'content',
    tr("Pixel-art virtual office for following your Codex and Claude Code agents in real time."),
  );

  const params = new URLSearchParams(location.search);
  const chatView = params.get('view') === 'chat';
  // Named tabs let the office and the chat window bring each other forward without reloading.
  if (!window.name) window.name = chatView ? CHAT_WINDOW_NAME : OFFICE_WINDOW_NAME;
  if (chatView) document.documentElement.classList.add('is-chat-window');
  const store = new OfficeStore({ mock: params.has('mock'), entryUrl });
  const plant = !chatView && !store.mock ? new ExecutorPlant(store, location.origin) : undefined;
  const worldCanvas = document.getElementById('world') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const onDaylight = createDaylightPalette();
  const world = createWorld(worldCanvas, plant ?? store, { onDaylight, trackDot: !chatView && onHost() });
  const fromCircuit = !store.mock && ownerAccess() && params.get('from') === 'circuit';
  const loadCircuitView = () => import('./ui/circuit-view');
  const circuit = !chatView && !store.mock && ownerAccess()
    ? mountCircuitHost(world, worldCanvas, uiRoot, loadCircuitView, () => circuitFallback(
      onHost() ? import.meta.env.VITE_CIRCUIT_ENTRY_URL : undefined, location.origin,
      () => fetch('/api/circuit/account', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status' }), signal: AbortSignal.timeout(7000), cache: 'no-store',
      }),
      () => fetch('/api/circuit/config', { signal: AbortSignal.timeout(4000), cache: 'no-store' }),
    ), () => loadPrefs(safeLocalStorage()).daylight, onDaylight)
    : undefined;
  mountUi(uiRoot, world, { kind: 'owner', store, fromCircuit, circuit, plant,
    ...(chatView && { chatWindow: { agent: params.get('agent'), params } }) });
  if (chatView) {
    world.setSuspended?.(true);
    followOfficeDaylight(onDaylight);
  }
  if (fromCircuit) restoreStandaloneCircuitPlayer(world);
  if (params.get('view') === 'circuit') void circuit?.show();
  else if (circuit) scheduleCircuitPrewarm(loadCircuitView);
  if (!chatView) mountMeetingBoard(uiRoot, world.meetingBoard, store.mock);
  if (!chatView && (store.mock || ownerAccess())) mountProjectChanges(uiRoot, store, world);
  void connectOffice(store, loadAccess).then(() => { if (access().executor) plant?.start(); });
  window.addEventListener('pagehide', () => plant?.stop());
  window.addEventListener('pageshow', event => { if (event.persisted && access().executor) plant?.start(); });

  // Facilitates debugging by the browser console.
  Object.assign(window, { bitbuddies: { store, world } });
}

function scheduleCircuitPrewarm(load: () => Promise<unknown>): void {
  const run = () => { void load().catch(() => {}); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 800);
}

function restoreStandaloneCircuitPlayer(world: ReturnType<typeof createWorld>): void {
  try {
    const player: unknown = JSON.parse(sessionStorage.getItem('bitbuddies:circuit:own-office') ?? 'null');
    if (!player || typeof player !== 'object' || !('name' in player) || typeof player.name !== 'string') return;
    world.setOfficePlayer({ name: player.name, onReceptionExit: () => location.assign('/circuit/?from=office') });
  } catch { /* The standalone office is still usable without session storage. */ }
}
