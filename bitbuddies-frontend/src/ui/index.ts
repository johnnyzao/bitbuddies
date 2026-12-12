// BitBuddies interface (DOM panels on office canvas).
// Mounts the account usage bar and other panels using OfficeStore and WorldApi.
// The interface includes the sidebar, detail drawer, feed, notices, settings, help and loading states.
// Incremental DOM: snapshots (up to ~ 5/s) only mark UI as "dirty"; everything is reconciled once per frame.
import { access, onAccessChange, ownerAccess } from '../net/access';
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

import type { OfficeStore, OfficeViewStore } from '../net/store';
import { parseExecutorAction, type ExecutorPlant } from '../net/executor-plant';
import { ExecutorPlantMenu } from './executor-plant';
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
import type { OfficeViewContext, OfficeVisitUi, UiComponent, UiContext } from './context';
import { DayLauncher } from './daystats-launcher';
import { RoomRenamer } from './roomrename';
import { h, iconButton } from './dom';
import { installControlFeedback } from './icons';
import { Drawer } from './drawer';
import { FeedPanel } from './feed';
import { HelpDialog } from './help';
import { HistoryDialog } from './history';
import { Deliveries } from './deliveries';
import { mountReviewRoom } from './review-room';
import { ICONS } from './icons';
import { Notifier } from './notify';
import { PERMISSION_FOCUS_EVENT } from './permission';
import { focusNextRequest } from './request-queue';
import { ProjectGoals } from './project-goals';
import { connectOfficePreferences, PREFS_KEY, safeLocalStorage } from './prefs';
import { ProjectIcons } from './project-icons';
import { SettingsDialog } from './settings';
import { ReceptionNotebook } from './reception-notebook';
import { ReleaseMail } from './release-mail';
import { Sidebar } from './sidebar';
import { SoundControl } from './sound';
import { TERMINAL_UNAVAILABLE_HINT, TerminalPanel } from './terminal';
import { WorkTransferMarkers } from './work-transfer-markers';
import { PtyPanel } from './pty';
import { TimelapsePlayer } from './timelapse';
import { TopBar } from './topbar';
import { FreeArea } from './viewport';
import { ChatWindow } from './chat-window';
import { ChatLaunchController } from './chat-launch-controller';
import { mountPlanningChat } from './planning-chat';
import { mountPlanningChatOpening, openPlanningChatWindow } from './planning-chat-opening';
import { CHAT_WINDOW_NAME, chatWindowUrl, connectChatWindowLink, OFFICE_WINDOW_NAME, openNamedTab } from './chat-window-link';
import { initialChatAgent } from './chat-window-model';
import { tr } from '../../../shared/i18n';

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
}

type OfficeWorld = ReturnType<typeof import('../world').createWorld>;
type CircuitEntry = { readonly active: boolean; readonly arrivedFromStreet: boolean; show(): Promise<void> };
type UiSource =
  | { kind: 'owner'; store: OfficeStore; fromCircuit: boolean; circuit?: CircuitEntry; plant?: ExecutorPlant;
    chatWindow?: { agent: string | null; params?: URLSearchParams } }
  | { kind: 'visit'; store: OfficeViewStore; visit: OfficeVisitUi };

/** Mount the office chrome against one scene. Only the owner source can mount private tools. */
export function mountUi(root: HTMLElement, world: OfficeWorld, source: UiSource): () => void {
  const { store } = source;
  const visit = source.kind === 'visit' ? source.visit : undefined;
  const circuit = source.kind === 'owner' ? source.circuit : undefined;
  const chatWindow = source.kind === 'owner' ? source.chatWindow : undefined;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const plant = source.kind === 'owner' ? source.plant : undefined;
  const executorMenu = plant ? new ExecutorPlantMenu(plant, signal) : undefined;
  installControlFeedback(root);
  const preferences = connectOfficePreferences(
    store.mock ? null : safeLocalStorage(),
    options => world.setOptions(options),
    invalidate,
    !!visit,
  );
  if (!visit && !store.mock) window.addEventListener('storage', event => {
    if (event.storageArea === safeLocalStorage() && (event.key === PREFS_KEY || event.key === null)) preferences.syncChatSuggestions();
  }, { signal });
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
  let tools: ReturnType<typeof mountOfficeTools> | undefined;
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
    if (!store.mock && !root.hidden && (access().local || access().owner === true)) void projectIcons.load();
  };
  if (!visit && typeof window !== 'undefined') {
    loadProjectIcons();
    window.addEventListener('focus', loadProjectIcons, { signal });
  }
  const perspective = officePerspective({
    cancelFocus: () => area.clearIntent(),
    overview: () => world.overview(),
    zoom: factor => world.zoomBy(factor),
    replayOpen: () => !!tools?.timelapse.isOpen,
    terminalOpen: () => !!tools?.terminal.isOpen,
    closeLiveTerminal: () => tools?.terminal.close(),
    toggleReplay: () => tools?.timelapse.toggle(),
  });
  const ctx: OfficeViewContext = {
    store,
    visit,
    signal,
    projectIcons,
    world,
    root,
    get prefs() {
      return preferences.read();
    },
    updatePrefs: preferences.change,
    now: () => clock.now(tools?.timelapse.replayTime),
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

  // The shared layout never needs local API capabilities. Narrow the context only for the owner.
  const owner = source.kind === 'owner' ? Object.assign(ctx, { store: source.store }) : undefined;
  const openChats = owner && !chatWindow ? () => {
    openNamedTab(CHAT_WINDOW_NAME, chatWindowUrl(undefined, owner.store.mock));
  } : undefined;
  topbar = new TopBar(ctx, owner && source.kind === 'owner' ? {
    ctx: owner, fromCircuit: source.fromCircuit, circuit,
    intelligenceTerminal: world.intelligenceTerminal, focusVisitor: world.focusVisitor,
    openChats,
    openProjects: openChats && !owner.store.mock && ownerAccess()
      ? () => { openNamedTab('bitbuddies-projects', '/?view=projects'); } : undefined,
  } : undefined);
  sidebar = new Sidebar(ctx);
  if (owner && source.kind === 'owner') tools = mountOfficeTools(owner, world, topbar, source.fromCircuit, circuit, !!chatWindow);
  if (executorMenu) topbar.addPanelButton(executorMenu.button, tr('Other computers'), true);
  drawer = new Drawer(ctx, tools?.drawer);
  const feed = new FeedPanel(ctx);
  settings = new SettingsDialog(ctx, tools?.settings);
  help = new HelpDialog(!!visit, signal);
  root.classList.add('ui-root', 'layout-on-call');
  root.append(topbar.el, topbar.footer, sidebar.el, feed.el, drawer.el, settings.el, help.el, live, ...(tools?.elements ?? []));
  if (executorMenu) root.append(executorMenu.el);
  area = new FreeArea(world, { root, topbar: topbar.el, summary: topbar.summary, sidebar: sidebar.el, drawer: drawer.el, feed: feed.el }, () => ({
    sidebar: panels.isOpen('sidebar'),
    feed: panels.isOpen('feed'),
    drawer: selection.target !== null && !drawer.floating,
    narrow: typeof innerWidth === 'number' ? innerWidth <= 700 : ctx.isNarrow(),
  }), signal);
  drawer.onLayoutChange = () => applyLayout();
  root.addEventListener('office-summary-layout', () => area.schedule(), { signal });
  root.addEventListener('office-arrival', () => { loadProjectIcons(); applyLayout(); invalidate(); }, { signal });

  const components: UiComponent[] = [topbar, sidebar, drawer, feed, settings, ...(tools?.components ?? [])];
  if (openChats) {
    const render = mountPlanningChat(root, world.planningComputer, () => openPlanningChatWindow(store.mock), () => !store.replaying, signal);
    components.push({ render });
  }
  if (chatWindow && tools && owner) mountChatWindow(owner, tools, chatWindow.agent, components, chatWindow.params);

  // ---------------------------------------------------------------- pooled rendering by frame
  const rendering = new OfficeRenderQueue({
    hidden: () => document.hidden || Boolean(root.hidden),
    nextFrame: run => { requestAnimationFrame(run); },
    idle: run => { setTimeout(run, 500); },
  }, renderAll, () => {
    if (!signal.aborted) tools?.renderNotices();
  });

  function renderAll(): void {
    if (signal.aborted) return;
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
    if (!signal.aborted) rendering.changed();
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

  trackOfficeDraws(root, store, clock, invalidate, signal);
  const offAccess = owner && onAccessChange(invalidate);
  const offSelect = world.onSelect(target => {
    if (target && plant?.isProjected(target.type, target.id)) {
      if (target.type === 'agent') executorMenu?.openSession(target.id);
      world.select(null);
    } else selection.accept(target);
  });
  signal.addEventListener('abort', () => { offAccess?.(); offSelect(); }, { once: true });
  narrowMq?.addEventListener('change', () => {
    applyLayout();
    invalidate();
  }, { signal });
  const sceneHasFocus = () => !root.hidden && !circuit?.active && !chatWindow;
  const offShortcuts = attachOfficeShortcuts(globalThis, {
    followsText: target => !sceneHasFocus() || isTypingTarget(target), mock: store.mock,
    editing: () => !!document.querySelector('dialog.bb-popup:modal'),
    modalEscape: () => !sceneHasFocus() || help.isOpen || settings.isOpen || !!tools?.history.isOpen ||
      !!root.querySelector('dialog:modal, :popover-open') || !!document.querySelector('#ui-wardrobe:modal'),
    closeOffice: [
      () => topbar.dismissTools(),
      () => {
        if (!tools?.terminal.isOpen) return false;
        tools.terminal.escape();
        return true;
      },
      () => {
        if (!ctx.isNarrow() || !panels.isOpen('sidebar')) return false;
        ctx.togglePanel('sidebar', false);
        return true;
      },
      () => { if (!selection.target) return false; ctx.select(null); return true; },
      () => { if (!visit) return false; visit.onLeave(); return true; },
    ],
    perform: {
      search: () => ctx.focusSearch(),
      help: () => help.open(),
      follow: () => {
        if (selection.target?.type === 'agent') drawer.toggleFollow();
        else ctx.announce(tr("Select an agent to follow."));
      },
      overview: () => ctx.camera('overview'),
      avatar: () => { area.clearIntent(); topbar.focusVisitor(); },
      dock: () => ctx.togglePanel('sidebar'),
      feed: () => ctx.togglePanel('feed'),
      ...(tools && owner ? {
        terminal: () => tools?.router.keyboard(selection.target?.type === 'agent' ? selection.target.id : null),
        replay: () => ctx.toggleTimelapse(),
        permission: () => focusNextRequest(owner),
        day: () => tools?.day.toggle(),
      } : {}),
    },
  });
  signal.addEventListener('abort', offShortcuts, { once: true });

  preferences.start();
  applyLayout();
  renderAll();
  return () => lifetime.abort();
}

type OfficeTools = ReturnType<typeof mountOfficeTools>;

/** ?view=chat: the chat center fills the tab, with the sessions sidebar beside it. */
function mountChatWindow(ctx: UiContext, tools: OfficeTools, requested: string | null,
  components: UiComponent[], params?: URLSearchParams): void {
  const { root, store } = ctx;
  root.classList.add('is-chat-window');
  mountPlanningChatOpening(ctx.signal);
  document.title = tr('Chats') + ' · BitBuddies';
  const openOffice = () => {
    try {
      if (window.opener && !window.opener.closed && window.opener.location.origin === location.origin && window.opener.name === OFFICE_WINDOW_NAME) {
        window.opener.focus();
        return;
      }
    } catch { /* The opener no longer belongs to this office. */ }
    openNamedTab(OFFICE_WINDOW_NAME, store.mock ? '/?mock=1' : '/');
  };
  const openSessions = () => chats.toggleSidebar(true);
  const launch = new ChatLaunchController(ctx, tools.terminal.workspace, openOffice, openSessions, () => tools.terminal.agentId);
  const strict = params?.has('executor-action');
  let newChatRequested = params?.get('new') === '1' && !strict && !requested && access().terminal && ownerAccess();
  if (newChatRequested && !store.mock && params?.get('task') === '1') launch.prepareTask();
  const chats = new ChatWindow(ctx, {
    intelligence: () => {
      newChatRequested = false;
      tools.intelligence?.open();
    },
    completionSound: () => tools.settings.sound.board.play('chime'),
    newChat: () => {
      tools.intelligence?.leave();
      newChatRequested = true;
      const current = tools.terminal.agentId;
      const agent = current ? store.agent(current) : undefined;
      const room = agent && store.room(agent.roomId);
      tools.terminal.close();
      launch.showChat(true, room?.path, true);
    },
    syncNewChat: () => launch.showChat(!tools.terminal.isOpen && !tools.intelligence?.forming),
    history: () => tools.history.toggle(),
    openOffice,
    current: () => tools.terminal.agentId,
    open: id => { tools.intelligence?.leave(); tools.router.open(id); },
  });
  tools.intelligence?.connect(tools.terminal, openSessions,
    last => tools.settings.sound.board.play(last ? 'arcade' : 'table', { gain: .65 }));
  window.addEventListener('message', event => {
    if (event.origin === location.origin && event.data === 'bitbuddies:open-intelligence') {
      newChatRequested = false;
      tools.intelligence?.open();
    }
  }, { signal: ctx.signal });
  tools.terminal.addBarControl(iconButton(ICONS.sidebar, tr('Sessions'), openSessions, 'ui-chat-launch__sessions'));
  root.append(launch.el, chats.el);
  components.push(chats, launch);
  const intent = params && parseExecutorAction(params);
  const outcome = (text: string) => root.append(h('p', { class: 'ui-executor-plant__outcome', text, role: 'status' }));
  const first = () => {
    if (strict) {
      if (newChatRequested || tools.terminal.isOpen) return;
      const agent = requested ? store.agent(requested) : undefined;
      if (!intent || !agent || agent.sessionId !== intent.session || !access().executor || !access().terminal) {
        outcome(tr('The requested session is unavailable on this computer.'));
        return;
      }
      if (intent.action === 'terminal') tools.router.open(agent.id);
      else if (intent.action === 'deliveries') tools.deliveries.openForSession(agent);
      else {
        tools.terminal.open(agent.id);
        if (intent.action === 'preview') void tools.terminal.openSessionPreview(agent.id, agent.sessionId)
          .then(opened => { if (!opened && tools.terminal.agentId === agent.id) outcome(tr('No web preview is registered for this session.')); });
      }
      return;
    }
    if (params?.get('intelligence') === '1' && !requested && !newChatRequested) {
      tools.intelligence?.open();
      return;
    }
    if (newChatRequested) { launch.showChat(true, '', true); return; }
    const id = initialChatAgent(store.snapshot?.agents ?? [], requested, ctx.now(), ctx.prefs.hiddenAccounts);
    if (id && !tools.terminal.isOpen) tools.router.open(id);
  };
  if (store.snapshot) first();
  else {
    const off = store.on('snapshot', () => { off(); first(); });
    ctx.signal?.addEventListener('abort', off, { once: true });
  }
}

function linkButton(label: string, click: (button: HTMLButtonElement) => void, icon?: string): HTMLButtonElement {
  const mark = icon ? h('span', { class: 'ui-chat__link-icon', attrs: { 'aria-hidden': 'true' } }) : null;
  if (mark && icon) mark.innerHTML = icon;
  const button = h('button', { type: 'button', title: label, class: 'ui-btn ui-btn--sm ui-chat__window-link bb-press',
    attrs: { 'aria-label': label }, on: { click: () => click(button) } }, mark, h('span', { text: label }));
  return button;
}

function mountOfficeTools(ctx: UiContext, world: OfficeWorld, topbar: TopBar, fromCircuit: boolean, circuit?: CircuitEntry, windowed = false) {
  const { store, root } = ctx;
  const sound = new SoundControl(ctx);
  const notifier = new Notifier(ctx, sound.board);
  const pty = new PtyPanel(ctx, () => terminal.close());
  const terminal = new TerminalPanel(ctx, pty, { windowed });
  const transferMarkers = windowed ? undefined : new WorkTransferMarkers(ctx, world, (id, opener) => terminal.openWorkTransfer(id, opener));
  const history = new HistoryDialog(ctx, terminal);
  terminal.connectHistory(() => history.toggle());
  topbar.addPanelButton(history.button, tr("Session history"), true);
  const router = new OfficeTerminalRoute({
    agent: id => ctx.agent(id),
    advertised: () => !!store.snapshot?.meta.terminal,
    replaying: () => store.replaying,
    permitted: () => access().terminal,
    announce: reason => {
      const notice = reason === 'blocked' ? `${TERMINAL_UNAVAILABLE_HINT}.`
        : reason === 'absent' ? tr("The agent has already left the office.")
        : tr("Select an agent to open the terminal.");
      ctx.announce(notice);
    },
  }, pty, terminal);
  ctx.terminals = router;
  // The office and the chat window talk over a BroadcastChannel: each tab shows what the other asks for.
  const lifetime = ctx.signal ?? new AbortController().signal;
  const tell = connectChatWindowLink(message => {
    if (message.kind === 'open-chat' && windowed && message.agent) router.open(message.agent);
    else if (message.kind === 'show-agent' && !windowed && ctx.agent(message.agent)) ctx.select({ type: 'agent', id: message.agent }, { focus: true });
  }, lifetime);
  const deliveries = new Deliveries(ctx, terminal);
  const openReview = mountReviewRoom(root, world.reviewScreen, store, delivery => deliveries.openDelivery(delivery));
  if (windowed) {
    const showInOffice = () => {
      const agent = terminal.agentId;
      if (agent) openNamedTab(OFFICE_WINDOW_NAME, `/?agent=${encodeURIComponent(agent)}`, () => tell({ kind: 'show-agent', agent }));
    };
    terminal.addBarControl(linkButton(tr('Show in the office'), showInOffice, ICONS.office));
    terminal.connectSessionLinks(linkButton(tr('Show in the office'), showInOffice, ICONS.office),
      linkButton(tr('Review room TV'), openReview, ICONS.terminal));
  } else if (typeof window !== 'undefined') {
    terminal.addBarControl(linkButton(tr('Open in a window'), () => {
      const agent = terminal.agentId ?? undefined;
      if (openNamedTab(CHAT_WINDOW_NAME, chatWindowUrl(agent, store.mock), () => tell({ kind: 'open-chat', agent }))) terminal.close();
    }));
  }

  topbar.addPanelButton(deliveries.button, tr("Deliveries"));
  const goals = new ProjectGoals(ctx, id => deliveries.openById(id));
  const notebook = new ReceptionNotebook(ctx, world.receptionDesk, note => {
    const current = store.snapshot?.agents.find(agent => agent.account === note.account && agent.sessionId === note.sessionId);
    if (current) terminal.open(current.id);
    else terminal.openSession({ account: note.account, sessionId: note.sessionId, project: note.project, projectDir: '', lastAt: note.at, size: 0, open: false });
  });
  topbar.addPanelButton(notebook.button, tr('Reception notebook'), true);
  const releaseMail = windowed ? undefined : new ReleaseMail(ctx, world.releaseMailbox);
  if (releaseMail) topbar.addQuickAction(releaseMail.button);
  const link = typeof location === 'undefined' || windowed ? undefined : officeLink(new URL(location.href));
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
  const day = new DayLauncher(ctx, el => root.append(el));
  topbar.addPanelButton(day.button, tr("My day"), true);
  const renamer = new RoomRenamer(ctx);
  ctx.renameRoom = (id, at) => renamer.open(id, at);
  world.onRoomContextMenu?.((id, at) => renamer.open(id, at));
  world.onAgentNotice?.(id => {
    if (store.agent(id)?.permission) root.dispatchEvent(new CustomEvent(PERMISSION_FOCUS_EVENT, { detail: id }));
  });
  const ambient = officeAmbientUi(ctx, () => interactiveDemoHref(new URL(location.href),
    fromCircuit ? 'circuit' : circuit?.arrivedFromStreet ? 'native-circuit' : 'office'));
  if (!windowed) ambient.notices.el.append(notebook.brief.notice);
  const timelapse = new TimelapsePlayer(ctx);

  return {
    drawer: { ctx, terminal, pty, goals },
    settings: { ctx, notifier, sound },
    intelligence: topbar.intelligence,
    timelapse, history, terminal, router, day, deliveries,
    elements: [...(transferMarkers ? [transferMarkers.el] : []), timelapse.vignette, terminal.el, pty.el, timelapse.el, timelapse.badge, ...ambient.elements, ...(releaseMail ? [releaseMail.el] : []),
      history.el, deliveries.el, goals.el, notebook.el, renamer.el, ambient.startup.el],
    components: [...(transferMarkers ? [transferMarkers] : []), goals, terminal, pty, history, deliveries, notebook, ambient.notices, ...ambient.repaint,
      notifier, ambient.startup, timelapse, sound, day, ...(releaseMail ? [releaseMail] : [])],
    renderNotices: () => { notifier.render(); ambient.notices.render(); },
  };
}
