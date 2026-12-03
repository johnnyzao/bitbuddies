import { setAttr } from './dom';

type Frame = { sidebar: boolean; feed: boolean; drawer: boolean; narrow: boolean };
type LayoutPorts = {
  root: HTMLElement;
  dockButton: HTMLButtonElement;
  sidebar: HTMLElement;
  feedExpanded(open: boolean): void;
};

const markers: Record<keyof Frame, string> = {
  sidebar: 'has-sidebar',
  feed: 'has-feed',
  drawer: 'has-drawer',
  narrow: 'is-narrow',
};

export function applyOfficeChrome(ports: LayoutPorts, frame: Frame): void {
  const { root, dockButton, sidebar } = ports;
  const docked = frame.sidebar;
  setAttr(dockButton, 'aria-expanded', String(docked));
  if (!docked && sidebar.contains(root.ownerDocument.activeElement)) dockButton.focus({ preventScroll: true });
  sidebar.inert = !docked;
  ports.feedExpanded(frame.feed);
  for (const flag of Object.keys(markers) as (keyof Frame)[]) root.classList.toggle(markers[flag], frame[flag]);
}
