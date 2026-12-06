// BitBuddies interface (DOM panels on office canvas).
// Mounts the account usage bar and other panels using OfficeStore and WorldApi.
// The interface includes the sidebar, detail drawer, feed, notices, settings, help and loading states.
// Incremental DOM: snapshots (up to ~ 5/s) only mark UI as "dirty"; everything is reconciled once per frame.
import { access, onAccessChange } from '../net/access';
import '../../../identity/assets/brand/fonts/typography.css';
import '../../../identity/assets/brand/bitbuddies/palette.css';
import '../../../identity/icones/controlos.css';
import './styles.css';
import './agent-presence.css';
import './permission-card.css';
import './transcript-markdown.css';
import './terminal-shell.css';
import './transcript.css';
import './composer.css';
import './feed.css';
import './office-notices.css';
import './office-popover.css';
import './process-status.css';
import './replay-track.css';
import './office-dialogs.css';
import './dock-agents.css';
import './dock.css';
import './drawer-cards.css';
import './session-activity.css';
import './social-profile.css';
import './details-layout.css';
import './day-report.css';
import './delivery-panel.css';
import './settings-controls.css';
import './bitbuddies.css';
import './typography.css';
import './on-call.css';
import './component-motion.css';

import type { OfficeStore } from '../net/store';
import type { WorldApi } from '../world/api';
import { attachOfficeShortcuts } from './office-shortcuts';
import { OfficeRenderQueue } from './office-render-queue';
import { OfficeSelection } from './office-selection';
import { applyOfficeChrome } from './office-layout-chrome';
import { OfficeUiClock, trackOfficeDraws } from './office-ui-clock';
import { compactOfficePanels } from './office-availability';
import { interactiveDemoHref } from './office-demo';
import { OfficePanels } from './office-panels';
import { officePerspective } from './office-perspective';
import { officeAmbientUi } from './office-ambient-ui';
import { officeLink, openOfficeLink } from './office-link';
import { OfficeTerminalRoute } from './office-terminal-route';
import type { UiComponent, UiContext } from './context';
import { DayLauncher } from './daystats-launcher';
import { RoomRenamer } from './roomrename';
import { h } from './dom';
import { installControlFeedback } from './icons';
import { Drawer } from './drawer';
import { FeedPanel } from './feed';
import { HelpDialog } from './help';
import { HistoryDialog } from './history';
import { Deliveries } from './deliveries';
import { mountReviewRoom } from './review-room';
import { Notifier } from './notify';
import { PERMISSION_FOCUS_EVENT } from './permission';
import { focusNextRequest } from './request-queue';
import { MiniBulletin } from './mini-bulletin';
import { ProjectGoals } from './project-goals';
import { connectOfficePreferences, safeLocalStorage } from './prefs';
import { ProjectIcons } from './project-icons';
import { SettingsDialog } from './settings';
import { ShiftHandoff } from './shift-handoff';
import { Sidebar } from './sidebar';
import { SoundControl } from './sound';
import { ANTIGRAVITY_TERMINAL_HINT, TERMINAL_UNAVAILABLE_HINT, TerminalPanel } from './terminal';
import { PtyPanel } from './pty';
import { TimelapsePlayer } from './timelapse';
import { TopBar } from './topbar';
import { FreeArea } from './viewport';
import { tr } from '../../../shared/i18n';

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
}

export function createUI(root: HTMLElement, store: OfficeStore,
  world: WorldApi & Pick<ReturnType<typeof import('../world').createWorld>, 'planningBook' | 'intelligenceTable' | 'reviewScreen' | 'receptionDesk'>,
  fromCircuit = false, circuit?: { readonly active: boolean; readonly arrivedFromStreet: boolean; show(): Promise<void> }): void {
  installControlFeedback(root);
  const preferences = connectOfficePreferences(
    store.mock ? null : safeLocalStorage(),
    options => world.setOptions(options),
    invalidate,
  );
  const initial = preferences.read();
  const clock = new OfficeUiClock(() => Date.now());
  const narrowMq = typeof matchMedia === 'function' ? matchMedia('(max-width: 900px)') : null;
  const panels = new OfficePanels({
    sidebar: narrowMq?.matches ? false : initial.sidebarOpen,
    feed: narrowMq?.matches ? false : initial.feedOpen,
  }, compactOfficePanels(store));

  const live = h('div', { class: 'ui-sr', role: 'status', attrs: { 'aria-live': 'polite' } });

  let topbar: TopBar;
  let sidebar: Sidebar;
  let drawer: Drawer;
  let settings: SettingsDialog;
  let help: HelpDialog;
  let area: FreeArea;
  let timelapse: TimelapsePlayer;
  const selection = new OfficeSelection(world.getSelection(), {
    focus: target => target ? area.setIntent(target) : area.clearIntent(),
    releaseGuard: () => area.selectingFromUi(),
    layout: refocus => applyLayout({ refocus }),
    external: (before, after) => area.selectionChangedExternally(before, after),
    commit: (target, options) => world.select(target, options),
    changed: invalidate,
  });

  const projectIcons = new ProjectIcons(() => invalidate());
  const loadProjectIcons = () => {
    if (!store.mock && access().local && !access().remote) void projectIcons.load();
  };
  if (typeof window !== 'undefined') {
    loadProjectIcons();
    window.addEventListener('focus', loadProjectIcons);
  }
  const perspective = officePerspective({
    cancelFocus: () => area.clearIntent(),
    overview: () => world.overview(),
    zoom: factor => world.zoomBy(factor),
    replayOpen: () => timelapse.isOpen,
    terminalOpen: () => terminal.isOpen,
    closeLiveTerminal: () => terminal.close(),
    toggleReplay: () => timelapse.toggle(),
  });
  const ctx: UiContext = {
    store,
    projectIcons,
    world,
    root,
    get prefs() {
      return preferences.read();
    },
    updatePrefs: preferences.change,
    now: () => clock.now(timelapse?.replayTime),
    account: (id) => store.snapshot?.accounts.find((a) => a.id === id),
    agent: (id) => store.agent(id),
    selection: () => selection.target,
    select: (target, options) => selection.request(target, options),
    focusSelection: () => selection.center(),
    camera: perspective.apply,
    invalidate: () => invalidate(),
    togglePanel(name, open) {
      if (!panels.toggle(name, open, next => {
        if (!ctx.isNarrow()) ctx.updatePrefs(name === 'sidebar' ? { sidebarOpen: next } : { feedOpen: next });
      })) return;
      applyLayout();
      invalidate();
    },
    isPanelOpen: name => panels.isOpen(name),
    isNarrow: () => !!narrowMq?.matches,
    announce(text) {
      live.textContent = '';
      requestAnimationFrame(() => (live.textContent = text));
    },
    focusSearch() {
      if (!panels.isOpen('sidebar')) ctx.togglePanel('sidebar', true);
      requestAnimationFrame(() => sidebar.focusSearch());
    },
    openHelp: (section) => help.open(section),
    toggleSettings: () => settings.toggle(topbar.settingsBtn),
    openAbout: () => settings.showAbout(topbar.settingsBtn),
    toggleTimelapse: perspective.toggleReplay,
    isTimelapseOpen: perspective.replayOpen,
  };

  // ---------------------------------------------------------------- componentes
  const sound = new SoundControl(ctx);
  const notifier = new Notifier(ctx, sound.board);
  topbar = new TopBar(ctx, fromCircuit, circuit, world.planningBook, world.intelligenceTable);
  sidebar = new Sidebar(ctx);
  // Interactive terminal (Claude Code for real, within the browser): open, take over and terminate sessions.
  const pty = new PtyPanel(ctx, () => terminal.close());
  const terminal = new TerminalPanel(ctx, pty);
  // Session history (terminal): button in the top bar panel group.
  const history = new HistoryDialog(ctx, terminal);
  terminal.connectHistory(() => history.toggle());
  topbar.addPanelButton(history.button, tr("Session history"), true);
  // Agent terminal: the interactive if the session runs here; otherwise the reader, with "Take it from here" to
  // continue in this window (without reading, the interactive shows the "in another terminal" warning).
  const router = new OfficeTerminalRoute({
    agent: id => ctx.agent(id),
    advertised: () => !!store.snapshot?.meta.terminal,
    replaying: () => store.replaying,
    permitted: () => access().terminal,
    announce: reason => {
      const notice = reason === 'external' ? ANTIGRAVITY_TERMINAL_HINT
        : reason === 'blocked' ? `${TERMINAL_UNAVAILABLE_HINT}.`
        : reason === 'absent' ? tr("The agent has already left the office.")
        : tr("Select an agent to open the terminal.");
      ctx.announce(notice);
    },
  }, pty, terminal);
  ctx.terminals = router;
  // Deliveries: what the agents have finished (group's first button: it's what you use most on your phone).
  const deliveries = new Deliveries(ctx, terminal);
  mountReviewRoom(world.reviewScreen, store, delivery => deliveries.openDelivery(delivery));
  topbar.addPanelButton(deliveries.button, tr("Deliveries"));
  const goals = new ProjectGoals(ctx, id => deliveries.openById(id));
  const handoff = new ShiftHandoff(ctx, world.receptionDesk, delivery => deliveries.openDelivery(delivery), goals);
  topbar.addPanelButton(handoff.button, tr('Shift handoff'), true);
  const miniBulletin = new MiniBulletin(ctx);
  topbar.addPanelButton(miniBulletin.button, tr('Mini bulletin'), true);
  const link = typeof location === 'undefined' ? undefined : officeLink(new URL(location.href));
  if (link) {
    openOfficeLink(link.intent, {
      ready: () => !!store.snapshot,
      awaitSnapshot: run => store.on('snapshot', run),
      defer: run => { setTimeout(run, 300); },
      navigate: action => {
        if (action.kind === 'delivery') void deliveries.openById(action.id);
        else if (ctx.agent(action.id)) ctx.select({ type: 'agent', id: action.id }, { focus: true });
      },
    });
    window.history.replaceState(window.history.state, '', link.remaining);
  }
  drawer = new Drawer(ctx, terminal, pty, goals);
  const feed = new FeedPanel(ctx);
  settings = new SettingsDialog(ctx, notifier, sound);
  help = new HelpDialog();
  const day = new DayLauncher(ctx, (el) => root.append(el));
  topbar.addPanelButton(day.button, tr("My day"), true);
  // Right button in a room (side list or office): rename.
  const renamer = new RoomRenamer(ctx);
  ctx.renameRoom = (id, at) => renamer.open(id, at);
  world.onRoomContextMenu?.((id, at) => renamer.open(id, at));
  const ambient = officeAmbientUi(ctx, () => interactiveDemoHref(new URL(location.href),
    fromCircuit ? 'circuit' : circuit?.arrivedFromStreet ? 'native-circuit' : 'office'), miniBulletin);
  timelapse = new TimelapsePlayer(ctx);
  root.classList.add('ui-root', 'layout-on-call');
  root.append(timelapse.vignette, topbar.el, topbar.footer, sidebar.el, feed.el,
    drawer.el, terminal.el, pty.el, timelapse.el, timelapse.badge, ...ambient.elements,
    settings.el, history.el, deliveries.el, goals.el, handoff.el, miniBulletin.el, help.el, renamer.el, live, ambient.startup.el);
  area = new FreeArea(world, { root, topbar: topbar.el, summary: topbar.summary, sidebar: sidebar.el, drawer: drawer.el, feed: feed.el }, () => ({
    sidebar: panels.isOpen('sidebar'),
    feed: panels.isOpen('feed'),
    drawer: selection.target !== null && !drawer.floating,
    narrow: typeof innerWidth === 'number' ? innerWidth <= 700 : ctx.isNarrow(),
  }));
  drawer.onLayoutChange = () => applyLayout();
  root.addEventListener('office-summary-layout', () => area.schedule());
  root.addEventListener('office-arrival', () => invalidate());

  const components: UiComponent[] = [topbar, sidebar, goals, drawer, terminal, pty, history, deliveries, handoff, miniBulletin, feed,
    ambient.notices, settings, ...ambient.repaint, notifier, ambient.startup, timelapse, sound, day, ambient.releaseNotice];

  // ---------------------------------------------------------------- pooled rendering by frame
  const rendering = new OfficeRenderQueue({
    hidden: () => document.hidden || Boolean(root.hidden),
    nextFrame: run => { requestAnimationFrame(run); },
    idle: run => { setTimeout(run, 500); },
  }, renderAll, () => {
    notifier.render();
    ambient.notices.render();
  });

  function renderAll(): void {
    if (panels.setCompact(compactOfficePanels(store))) applyLayout();
    for (const c of components) {
      try {
        c.render();
      } catch (err) {
        console.error('[ui] fails to render', c.constructor.name, err);
      }
    }
  }

  function invalidate(): void {
    rendering.changed();
  }

  function applyLayout(options: { refocus?: boolean } = {}): void {
    applyOfficeChrome({ root, sidebar: sidebar.el, dockButton: topbar.dockButton, feedExpanded: open => feed.setExpanded(open) }, {
      sidebar: panels.isOpen('sidebar'),
      feed: panels.isOpen('feed'),
      drawer: Boolean(selection.target) && !drawer.floating,
      narrow: ctx.isNarrow(),
    });
    area.sync(options);
  }

  trackOfficeDraws(root, store, clock, invalidate);
  onAccessChange(() => invalidate());
  world.onSelect(target => selection.accept(target));
  world.onAgentNotice?.(id => {
    if (store.agent(id)?.permission) root.dispatchEvent(new CustomEvent(PERMISSION_FOCUS_EVENT, { detail: id }));
  });
  narrowMq?.addEventListener('change', () => {
    applyLayout();
    invalidate();
  });
  const dialogOwnsEscape = () => help.isOpen || settings.isOpen || history.isOpen;
  attachOfficeShortcuts(globalThis, {
    followsText: target => !!circuit?.active || isTypingTarget(target), mock: store.mock,
    editing: () => !!root.querySelector('dialog.bb-popup:modal'),
    modalEscape: () => !!circuit?.active || dialogOwnsEscape() || !!root.querySelector('dialog:modal, :popover-open'),
    closeOffice: [
      () => topbar.dismissTools(),
      () => { if (!terminal.isOpen) return false; terminal.escape(); return true; },
      () => {
        if (!ctx.isNarrow() || !panels.isOpen('sidebar')) return false;
        ctx.togglePanel('sidebar', false);
        return true;
      },
      () => { if (!selection.target) return false; ctx.select(null); return true; },
    ],
    perform: {
      search: () => ctx.focusSearch(),
      help: () => help.open(),
      follow: () => {
        if (selection.target?.type === 'agent') drawer.toggleFollow();
        else ctx.announce(tr("Select an agent to follow."));
      },
      terminal: toggleTerminal,
      replay: () => ctx.toggleTimelapse(),
      permission: () => focusNextRequest(ctx),
      overview: () => ctx.camera('overview'),
      day: () => day.toggle(),
      dock: () => ctx.togglePanel('sidebar'),
      feed: () => ctx.togglePanel('feed'),
    },
  });

  function toggleTerminal(): void {
    router.keyboard(selection.target?.type === 'agent' ? selection.target.id : null);
  }

  // ---------------------------------------------------------------- start
  preferences.start();
  applyLayout();
  renderAll();
}
