import template from '../../../circuit/scene/index.html?raw';
import previewStyles from '../../../circuit/scene/preview.css?raw';
import circuitStyles from '../../../circuit/scene/circuit.css?raw';
import type { DaylightMode } from '../world/api';
import { tr } from '../../../shared/i18n';
import '../../../circuit/scene/map-art.js';
import '../../../circuit/scene/layout.js';
import '../../../circuit/scene/environment-layout.js';
import '../../../circuit/scene/blocks-layout.js';
import '../../../circuit/scene/extension-art.js';
import '../../../circuit/scene/blocks-art.js';
import '../../../circuit/scene/hinged-door.js';
import '../../../circuit/scene/door-art.js';
import '../../../circuit/scene/landscape-art.js';
import '../../../circuit/scene/street-art.js';
import '../../../circuit/scene/growth.js';
import '../../../circuit/scene/blocks-world.js';
import '../../../circuit/scene/ambience.js';
import '../../../circuit/scene/actors-source';
import '../../../circuit/scene/motion-source';
import '../../../circuit/scene/roof-labels.js';
import '../../../circuit/scene/account.js';
import '../../../circuit/scene/server-panel.js';
import '../../../circuit/scene/visits-panel.js';
import '../../../circuit/scene/circuit.js';

type SceneView = { show(): void; hide(): void; leaveVisit(): void };
type View = SceneView & { setVisiting(active: boolean): void };
type Options = {
  onOffice(player?: { name: string }): Promise<void>;
  onVisit?(visit: unknown): void;
  interiorPosition?(): unknown;
  onAccount(path: string): void;
  daylight(): DaylightMode;
};
function serverPanelText() {
  return {
    labels: {
      '': tr("Server"),
      heading: tr("Circuit server"),
      close: tr("Close"),
      'current-label': tr("Current server"),
      'invite-label': tr("Public invite from this PC"),
      copy: tr("Copy invite"),
      'no-invite': tr("This PC has no public invite."),
      change: tr("Switch server"),
      disconnect: tr("Disconnect from this server"),
      'next-label': tr("HTTPS address of the new server"),
      connect: tr("Test and connect"),
      cancel: tr("Cancel"),
    },
    messages: {
      loading: tr("Checking the server…"),
      unavailable: tr("The server configuration could not be loaded."),
      connecting: tr("Testing the connection…"),
      disconnecting: tr("Disconnecting from the server…"),
      invalid: tr("Use a valid HTTPS address."),
      unreachable: tr("Could not connect to that Circuit server."),
      incompatible: tr("This server is not compatible with this Circuit version."),
      managed: tr("This Circuit server is managed by this installation."),
      disconnectFailed: tr("Could not disconnect from this server."),
      copied: tr("Invite copied."),
      copyFailed: tr("Could not copy. You can copy the selected address."),
    },
  };
}
function visitsPanelText() {
  return {
    labels: {
      '': tr("Visits"),
      heading: tr("Office visits"),
      close: tr("Close"),
      description: tr("Circuit members can see room names and visible agent activity. They cannot access code, conversations, or terminals."),
    },
    messages: {
      allow: tr("Allow visits"),
      stop: tr("Close visits"),
      open: tr("Your office is open to visits."),
      closed: tr("Your office is closed to visits."),
      error: tr("Could not change office visits. Try again."),
    },
  };
}
declare global {
  interface Window { CircuitScene: { mount(root: ShadowRoot, options: Options & {
    serverPanel: ReturnType<typeof serverPanelText>;
    visitsPanel: ReturnType<typeof visitsPanelText>;
  }): SceneView } }
}

export function mountCircuitView(options: Options): View {
  const host = document.createElement('section');
  host.id = 'bitbuddies-circuit';
  host.dataset.mode = 'day';
  host.hidden = true;
  const root = host.attachShadow({ mode: 'open' });
  const streetKeys = new Set<string>();
  root.addEventListener('keydown', event => {
    if (!(event instanceof KeyboardEvent)) return;
    // A movement key held through the reception portal must be pressed again on the street.
    if (/^(Arrow(Up|Down|Left|Right)|Key[WASD])$/.test(event.code)) {
      if (event.repeat && !streetKeys.has(event.code)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      streetKeys.add(event.code);
    }
    if (event.key === 'Enter' && event.target instanceof HTMLElement && event.target.closest('button, a, input')) {
      event.stopPropagation();
    }
  });
  root.addEventListener('keyup', event => { if (event instanceof KeyboardEvent) streetKeys.delete(event.code); });
  const source = new DOMParser().parseFromString(template, 'text/html');
  const main = document.importNode(source.querySelector('main')!, true);
  const canvas = main.querySelector<HTMLCanvasElement>('#map')!;
  const streetTools = main.querySelector<HTMLElement>('.circuit-street-tools');
  if (streetTools) {
    const wardrobeBtn = document.createElement('button');
    wardrobeBtn.type = 'button';
    wardrobeBtn.className = 'circuit-wardrobe-btn';
    wardrobeBtn.setAttribute('aria-haspopup', 'dialog');
    wardrobeBtn.setAttribute('aria-controls', 'ui-wardrobe');
    wardrobeBtn.title = tr("Wardrobe");
    wardrobeBtn.innerHTML =
      `<svg width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" focusable="false">`
      + `<path fill="currentColor" d="M7 1h2v1H7zM6 2h1v1H6zM9 2h1v2H9zM8 4h1v1H8zM7 5h1v1H7zM6 6h3v1H6zM4 7h2v1H4zM9 7h2v1H9zM2 8h2v1H2zM11 8h2v1h-2zM1 9h1v1H1zM13 9h1v1h-1zM1 10h13v1H1zM2 12h11v1H2zM2 13h1v2H2zM12 13h1v2h-1z"/>`
      + `</svg><span>${tr("Wardrobe")}</span>`;
    wardrobeBtn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('bitbuddies:open-wardrobe'));
    });
    streetTools.prepend(wardrobeBtn);
  }
  host.setAttribute('aria-label', 'BitBuddies Circuit');
  const styles = document.createElement('style');
  const combinedStyles = (previewStyles
    .replace(/^@font-face\{[^}]*\}\s*/gm, '')
    .replaceAll(':root[data-mode=night]', ':host([data-mode=night])')
    .replaceAll(':root', ':host')
    .replace(/^body\{/m, ':host{')
    .replaceAll('url("assets/', 'url("/circuit/assets/') + circuitStyles)
    .replaceAll('"Jersey 15",Jersey', '"Jersey 15"')
    .replace(/\bPixelify\b/g, '"Pixelify Sans"')
    .replace(/\bJersey\b(?! 15)/g, '"Jersey 15"');
  styles.textContent = combinedStyles + `
      :host{position:fixed;inset:0;z-index:1000;overflow:hidden;overscroll-behavior:contain}
      :host([hidden]){display:none}
      .circuit-wardrobe-btn{display:inline-flex;align-items:center;gap:6px;
        min-height:32px;padding:5px 10px;background:#182d37;color:#f2fbff;border:1px solid #718a91;
        box-shadow:2px 3px 0 #15262b66;font:400 16px/1 "Jersey 15",monospace;letter-spacing:.04em;
        text-transform:uppercase;cursor:pointer}
      .circuit-wardrobe-btn:hover{background:#a9e9e9;color:#151c1f;border-color:#386f76}
      .circuit-wardrobe-btn:focus-visible{outline:2px solid #a9e9e9;outline-offset:2px}
      .circuit-wardrobe-btn svg{flex:none}
    `;
  root.append(styles, main);
  document.body.append(host);
  const scene = window.CircuitScene.mount(root, { ...options, serverPanel: serverPanelText(), visitsPanel: visitsPanelText() });
  return {
    show() {
      host.style.visibility = '';
      host.inert = false;
      streetKeys.clear();
      host.hidden = false;
      scene.show();
      canvas.focus({ preventScroll: true });
    },
    hide() {
      scene.hide();
      host.hidden = true;
    },
    leaveVisit() {
      scene.leaveVisit();
    },
    setVisiting(active) {
      host.style.visibility = active ? 'hidden' : '';
      host.inert = active;
      if (!active && !host.hidden) canvas.focus({ preventScroll: true });
    },
  };
}
