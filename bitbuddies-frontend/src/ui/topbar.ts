// Top bar: brand, connection, counters, use on account and control buttons.
import { PROJECT_CENTER_ICON } from './office-menu-art';
import type { OfficeViewContext, UiComponent, UiContext } from './context';
import { OfficeCounterBoard } from './office-counter-board';
import { OfficeLinkIndicator } from './office-link-indicator';
import { h, iconButton, setHidden, setStyleVar, setText } from './dom';
import { formatInt } from './format';
import { ICONS, pixelIcon, playControlFeedback } from './icons';
import { TIMELAPSE_ICONS } from './timelapse';
import { focusPermission } from './permission';
import { UsageCards } from './usage';
import { IntelligenceCenter } from './intelligence-center';
import type { OfficeSurfaceWorld } from '../world';
import { attachVersionChip } from './version';
import { wordmark } from './widgets';
import type { DemoPermissionKind } from '../../../shared/demo/permission';
import { tr } from '../../../shared/i18n';
import { brandMark } from './brand';
import { officeReturnHref } from './office-demo';
import { mountCircuitProfile, mountVisitorProfile } from './circuit-profile';
import { OPEN_WARDROBE_EVENT, WardrobeModal } from './wardrobe-modal';
import { DotAppearanceDialog } from './dot-appearance-dialog';

const WARDROBE_ICON = pixelIcon([
  '................',
  '.......##.......',
  '......#..#......',
  '.........#......',
  '........#.......',
  '.......#........',
  '......###.......',
  '....##...##.....',
  '..##.......##...',
  '.#...........#..',
  '.#############..',
  '................',
  '..###########...',
  '..#.........#...',
  '..#.........#...',
  '................',
], { '#': 'var(--bitbuddies-control-ink, var(--bitbuddies-color-text, currentColor))' }, 'ui-px-icon bitbuddies-control-icon', 1);

function labeledLink(icon: string, label: string, href: string, className: string): HTMLAnchorElement {
  const mark = h('span', { class: 'ui-icon', attrs: { 'aria-hidden': 'true' } });
  mark.innerHTML = icon;
  return h('a', { class: className, title: label, attrs: { href, 'aria-label': label } },
    mark, h('strong', { text: label }));
}

export class TopBar implements UiComponent {
  readonly el: HTMLElement;
  readonly footer: HTMLElement;
  readonly dockButton: HTMLButtonElement;
  readonly summary: HTMLElement;
  private readonly connection = new OfficeLinkIndicator();
  private readonly counters: OfficeCounterBoard;
  private usage?: UsageCards;
  private readonly cameraGroup: HTMLElement;
  private readonly version?: ReturnType<typeof attachVersionChip>;
  private readonly dockCount = h('span', { class: 'on-call-count' });
  private readonly summaryButton: HTMLButtonElement;
  private readonly toolsButton: HTMLButtonElement;
  private readonly tools: HTMLElement;
  private restoreToolsFocus = false;
  private readonly popupTools = new Set<HTMLElement>();
  private timelapseBtn?: HTMLButtonElement;
  readonly settingsBtn: HTMLButtonElement;
  private readonly wardrobeBtn: HTMLButtonElement;
  private readonly chatTool?: HTMLButtonElement;
  private readonly intelligence?: IntelligenceCenter;
  private readonly updateProfile?: () => void;
  private readonly visitorFocus: HTMLButtonElement;
  private readonly panelGroup: HTMLElement;

  constructor(private ctx: OfficeViewContext, private owner?: {
    ctx: UiContext;
    fromCircuit: boolean;
    circuit?: { readonly arrivedFromStreet: boolean; show(): Promise<void> };
    intelligenceTerminal: OfficeSurfaceWorld;
    focusVisitor(): void;
    openChats?: () => void;
    openProjects?: () => void;
  }) {
    const { visit, signal } = ctx;
    const { fromCircuit, circuit, intelligenceTerminal, openChats } = owner ?? {};
    const mark = brandMark(32);

    this.counters = new OfficeCounterBoard(ctx);
    this.summary = this.counters.el;
    this.summaryButton = iconButton(ICONS.chevronDown, tr("Office summary"), () => this.setSummary(this.summary.inert), 'on-call-counter-toggle');
    this.summaryButton.setAttribute('aria-controls', this.summary.id);
    this.summaryButton.setAttribute('aria-expanded', 'false');
    if (owner) this.usage = new UsageCards(owner.ctx);

    this.dockButton = iconButton(ICONS.sidebar, tr("Bit Circuit"), () => ctx.togglePanel('sidebar'), 'ui-panel on-call-launch');
    this.dockButton.setAttribute('aria-controls', 'ui-sidebar');
    this.dockButton.setAttribute('aria-expanded', String(ctx.isPanelOpen('sidebar')));
    this.dockButton.append(h('strong', { text: tr("Bit Circuit") }), this.dockCount);
    if (owner) {
      this.timelapseBtn = iconButton(TIMELAPSE_ICONS.timelapse, tr("Timelapse: replay the day (L)"), () => ctx.toggleTimelapse(), 'ui-btn-timelapse');
      this.timelapseBtn.setAttribute('aria-haspopup', 'dialog');
      this.timelapseBtn.setAttribute('aria-controls', 'ui-timelapse');
    }
    this.settingsBtn = iconButton(ICONS.settings, tr("Settings"), () => ctx.toggleSettings());
    this.settingsBtn.setAttribute('aria-haspopup', 'dialog');
    this.settingsBtn.setAttribute('aria-controls', 'ui-settings');
    this.settingsBtn.setAttribute('aria-expanded', 'false');
    if (owner) {
      const wardrobe = new WardrobeModal(msg => ctx.announce(msg));
      document.body.append(wardrobe.el);
      window.addEventListener(OPEN_WARDROBE_EVENT, () => wardrobe.show(), { signal });
    }
    this.wardrobeBtn = iconButton(WARDROBE_ICON, tr("Wardrobe"),
      () => window.dispatchEvent(new CustomEvent(OPEN_WARDROBE_EVENT)), 'ui-btn-wardrobe');
    this.wardrobeBtn.setAttribute('aria-haspopup', 'dialog');
    this.wardrobeBtn.setAttribute('aria-controls', 'ui-wardrobe');
    const dotSettings = owner && !ctx.store.mock ? new DotAppearanceDialog() : null;
    const dotButton = dotSettings && iconButton(ICONS.office, tr('My Dot'), () => dotSettings.open(), 'ui-btn-dot');
    if (dotSettings && dotButton) {
      ctx.root.append(dotSettings.el);
      dotButton.setAttribute('aria-haspopup', 'dialog');
      dotButton.setAttribute('aria-controls', dotSettings.el.id);
    }
    this.version = owner ? attachVersionChip(owner.ctx) : undefined;
    const status = h('div', { class: 'ui-topbar__status' }, this.connection.el, this.version?.el, this.connection.demo);
    this.visitorFocus = iconButton(ICONS.center, tr("Center on my avatar (C)"), () => this.focusVisitor());
    const viewGroup = h(
      'div',
      { class: 'ui-panel ui-btn-group on-call-camera', role: 'group', attrs: { 'aria-label': tr("Camera") } },
      iconButton(ICONS.overview, tr("Center view (O)"), () => ctx.camera('overview')),
      this.visitorFocus,
      iconButton(ICONS.zoomOut, tr("Zoom out (−)"), () => ctx.camera('zoomOut')),
      iconButton(ICONS.zoomIn, tr("Zoom in (+)"), () => ctx.camera('zoomIn')),
    );
    this.cameraGroup = viewGroup;
    const url = new URL(location.href);
    const demoReturnHref = ctx.store.mock ? officeReturnHref(url) : undefined;
    const demoReturn = demoReturnHref
      ? labeledLink(ICONS.office, tr("Back to the office"), demoReturnHref, 'ui-panel on-call-launch on-call-demo-return')
      : null;
    const companions = h('div', { class: 'on-call-companions' }, this.dockButton, demoReturn);
    this.footer = h('div', { class: 'on-call-launches' }, companions);
    if (owner) {
      this.intelligence = new IntelligenceCenter(owner.ctx);
      ctx.root.append(this.intelligence.el);
      if (intelligenceTerminal) this.intelligence.mountTerminal(intelligenceTerminal);
    }
    let circuitProfile: ReturnType<typeof mountCircuitProfile> | undefined;
    let openingCircuit = false;
    const openCircuit = async (event: MouseEvent) => {
      if (!circuit || openingCircuit) return;
      const button = event.currentTarget as HTMLButtonElement;
      openingCircuit = true;
      button.setAttribute('aria-busy', 'true');
      try {
        await circuitProfile?.pending;
        const returning = !!circuitProfile?.returning;
        await new Promise<void>(done => playControlFeedback(button, returning ? 'circuitReturn' : 'circuitEnter', done));
        this.setTools(false);
        if (returning) this.toolsButton.focus({ preventScroll: true });
        if (returning && fromCircuit) location.assign('/circuit/?from=office');
        else await circuit.show();
      } catch {
        ctx.announce(tr("Could not open the Circuit."));
      } finally {
        button.removeAttribute('aria-busy');
        openingCircuit = false;
      }
    };
    const entryButton = circuit
      ? iconButton(ICONS.circuitEnter, tr("Enter the Circuit"), openCircuit, 'ui-btn-circuit on-call-circuit-entry')
      : null;
    const returnButton = visit
      ? iconButton(ICONS.circuitReturn, tr("Return to street"), () => { this.setTools(false); visit.onLeave(); }, 'ui-btn-circuit on-call-profile__return')
      : circuit ? iconButton(ICONS.circuitReturn, tr("Back to the Circuit"), openCircuit, 'ui-btn-circuit on-call-profile__return') : null;
    if (entryButton && returnButton) {
      entryButton.dataset.manualControlFeedback = returnButton.dataset.manualControlFeedback = '';
      returnButton.hidden = true;
    }
    const demoActions = ctx.store.mock
      ? h(
        'div',
        { class: 'ui-btn-group ui-demo-actions', role: 'group', attrs: { 'aria-label': tr("Demo requests") } },
        this.demoButton(ICONS.hand, tr("Simulate approval"), tr("Approval"), 'permission'),
        this.demoButton(ICONS.feed, tr("Simulate question"), tr("Question"), 'question'),
      )
      : null;
    const helpButton = iconButton(ICONS.help, tr("Help (?)"), () => ctx.openHelp());
    helpButton.setAttribute('aria-haspopup', 'dialog');
    helpButton.setAttribute('aria-controls', 'ui-help');
    for (const button of [this.intelligence?.button, this.timelapseBtn, this.wardrobeBtn, dotButton, this.settingsBtn, helpButton]) if (button) this.popupTools.add(button);
    this.chatTool = openChats && iconButton(ICONS.terminal, tr('Chat center'), openChats, 'on-call-chat-entry');
    const projects = owner?.openProjects && iconButton(PROJECT_CENTER_ICON, tr('Project Center'), owner.openProjects, 'on-call-projects-entry');
    this.panelGroup = h(
      'div',
      { class: 'ui-btn-group', role: 'group', attrs: { 'aria-label': tr("Panels") } },
      this.chatTool,
      projects,
      this.intelligence?.button,
      this.timelapseBtn,
      this.wardrobeBtn,
      dotButton,
      this.settingsBtn,
      helpButton,
      returnButton,
    );
    if (projects) this.labelTool(projects, tr('Project Center'));
    if (this.chatTool) this.labelTool(this.chatTool, tr('Chat center'));
    if (this.intelligence) this.labelTool(this.intelligence.button, tr("Intelligence Center"));
    if (this.timelapseBtn) this.labelTool(this.timelapseBtn, tr("Replay the day"));
    this.labelTool(this.wardrobeBtn, tr("Wardrobe"));
    if (dotButton) this.labelTool(dotButton, tr('My Dot'));
    this.labelTool(this.settingsBtn, tr("Settings"));
    this.labelTool(helpButton, tr("Help"));
    if (returnButton) this.labelTool(returnButton, visit ? tr("Return to street") : tr("Back to the Circuit"));
    this.tools = h('div', { class: 'ui-panel on-call-menu__body', attrs: { id: 'office-tools', 'data-expanded': 'false' } }, this.panelGroup);
    this.tools.inert = true;
    this.toolsButton = h('button', { type: 'button', class: 'ui-icon-btn on-call-menu__trigger', text: '···', attrs: {
      'aria-label': tr("More tools"), 'aria-controls': this.tools.id, 'aria-expanded': 'false',
    }, on: { click: () => {
      const open = this.tools.inert;
      this.setTools(open);
      if (open) circuitProfile?.refresh();
    } } });
    if (visit) {
      this.updateProfile = mountVisitorProfile(this.toolsButton, this.tools, () => visit.visitorName, signal);
    } else if (entryButton && returnButton && circuit) {
      circuitProfile = mountCircuitProfile(this.toolsButton, this.tools, this.panelGroup, entryButton, returnButton, () => fromCircuit || circuit.arrivedFromStreet, ctx.announce);
      if (url.searchParams.get('view') !== 'circuit') circuitProfile.refresh();
      ctx.root.addEventListener('office-arrival', circuitProfile.refresh);
      window.addEventListener('pageshow', event => { if (event.persisted) circuitProfile?.refresh(); });
    }
    const menu = h('div', { class: 'on-call-menu' }, this.toolsButton, this.tools);
    const clickedTool = (event: Event) => event.target instanceof Element ? event.target.closest('button') : null;
    this.tools.addEventListener('click', event => {
      const tool = clickedTool(event);
      if (!tool || !this.popupTools.has(tool) || tool.disabled || tool.getAttribute('aria-disabled') === 'true') return;
      this.setTools(false);
      // Move focus before showModal (including lazy-loaded My day) so the browser restores the trigger.
      this.toolsButton.focus({ preventScroll: true });
    }, true);
    this.tools.addEventListener('click', event => {
      const tool = clickedTool(event);
      if (!tool || this.popupTools.has(tool) || tool.disabled || tool.hasAttribute('aria-busy') || tool.getAttribute('aria-disabled') === 'true') return;
      this.setTools(false);
      this.restoreToolsFocus = !!ctx.root.querySelector('dialog:modal, :popover-open');
      if (!this.restoreToolsFocus) this.toolsButton.focus({ preventScroll: true });
    });
    const restoreFocus = () => {
      if (!this.restoreToolsFocus) return;
      this.restoreToolsFocus = false;
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!ctx.root.querySelector('dialog:modal, :popover-open')
          && (active === document.body || this.tools.contains(active))) this.toolsButton.focus({ preventScroll: true });
      });
    };
    ctx.root.addEventListener('close', event => { if (event.target instanceof HTMLDialogElement) restoreFocus(); }, true);
    ctx.root.addEventListener('toggle', event => {
      if (event.target instanceof HTMLElement && event.target.hasAttribute('popover')
        && (event as ToggleEvent).newState === 'closed') restoreFocus();
    }, true);
    document.addEventListener('pointerdown', event => {
      if (!menu.contains(event.target as Node)) this.setTools(false);
    }, { signal });

    this.el = h(
      'header',
      { class: 'ui-topbar', role: 'banner' },
      h(
        'div',
        { class: 'ui-topbar__left' },
        h(
          'div',
          { class: 'ui-brand' },
          mark,
          h('div', { class: 'ui-brand__text' }, wordmark(), status),
        ),
        this.summaryButton,
        this.summary,
      ),
      h('div', { class: 'ui-topbar__right' }, demoActions, viewGroup, this.usage?.el, menu, entryButton),
    );
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => {
        this.placeSummary();
        if (demoActions?.offsetWidth) setStyleVar(this.el, '--on-call-demo-actions-width', `${demoActions.offsetWidth}px`);
      });
      [this.el, this.summary, this.cameraGroup].forEach(el => observer.observe(el));
      if (demoActions) observer.observe(demoActions);
      const footerObserver = new ResizeObserver(() => {
        setStyleVar(this.ctx.root, '--on-call-companions-width', `${companions.offsetWidth}px`);
      });
      footerObserver.observe(companions, { box: 'border-box' });
      signal?.addEventListener('abort', () => { observer.disconnect(); footerObserver.disconnect(); }, { once: true });
    }
  }

  private labelTool(button: HTMLElement, label: string): void {
    button.classList.add('on-call-tool');
    button.append(h('span', { class: 'on-call-tool__label', text: label, attrs: { 'aria-hidden': 'true' } }));
  }

  private setTools(open: boolean): void {
    if (open === !this.tools.inert) return;
    this.tools.inert = !open;
    this.tools.dataset.expanded = String(open);
    this.toolsButton.setAttribute('aria-expanded', String(open));
  }

  private setSummary(open: boolean): void {
    const counters = [...this.summary.querySelectorAll<HTMLElement>('.ui-counter')];
    const last = counters.filter(counter => !counter.hidden).length - 1;
    let order = 0;
    for (const counter of counters) {
      counter.style.setProperty('--counter-open-delay', `${order * 72}ms`);
      counter.style.setProperty('--counter-close-delay', `${Math.max(last - order, 0) * 26}ms`);
      if (!counter.hidden) order++;
    }
    this.summary.inert = !open;
    this.summary.dataset.expanded = String(open);
    this.summaryButton.setAttribute('aria-expanded', String(open));
    this.placeSummary();
    this.ctx.root.dispatchEvent(new Event('office-summary-layout'));
  }

  private placeSummary(): void {
    const brandRight = this.summaryButton.getBoundingClientRect().right;
    const right = this.cameraGroup.getBoundingClientRect().left;
    const inline = String(innerWidth > 700 && right - brandRight > this.summary.offsetWidth + 18);
    if (inline === this.summary.dataset.inline) return;
    this.summary.dataset.inline = inline;
    this.ctx.root.dispatchEvent(new Event('office-summary-layout'));
  }

  dismissTools(): boolean {
    if (!this.tools.inert) {
      this.setTools(false);
      this.toolsButton.focus({ preventScroll: true });
      return true;
    }
    if (!this.summary.inert && (document.activeElement === this.summaryButton || this.summary.contains(document.activeElement))) {
      this.setSummary(false);
      this.summaryButton.focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  addQuickAction(button: HTMLElement): void {
    this.toolsButton.parentElement?.before(button);
  }

  /** Keep the chat entry first, even as the office mounts additional tools. */
  addPanelButton(btn: HTMLElement, label: string, popup = false): void {
    this.labelTool(btn, label);
    if (popup) this.popupTools.add(btn);
    if (this.chatTool) this.chatTool.after(btn);
    else this.panelGroup.prepend(btn);
  }

  render(): void {
    const { store } = this.ctx;
    const snap = store.snapshot;

    this.connection.update(store.connection, Boolean(snap?.meta.demo), this.ctx.visit?.officeName);
    this.updateProfile?.();
    setHidden(this.visitorFocus, !this.ctx.visit && !this.owner?.fromCircuit && !this.owner?.circuit?.arrivedFromStreet);
    this.counters.refresh();

    this.usage?.render();
    this.version?.render();
    if (this.intelligence) {
      setHidden(this.intelligence.button, store.replaying);
      this.intelligence.render();
    }

    this.dockButton.setAttribute('aria-expanded', String(this.ctx.isPanelOpen('sidebar')));
    const agents = snap?.agents.length ?? 0;
    setText(this.dockCount, `${formatInt(agents)} ${agents === 1 ? tr("agent") : tr("agents")}`);
    if (this.timelapseBtn) {
      this.timelapseBtn.setAttribute('aria-expanded', String(this.ctx.isTimelapseOpen()));
      setHidden(this.timelapseBtn, store.mock);
    }
  }

  focusVisitor(): void {
    if (this.visitorFocus.hidden) return;
    if (this.ctx.visit) this.ctx.visit.focusVisitor();
    else this.owner?.focusVisitor();
  }

  private simulateRequest(kind: DemoPermissionKind): void {
    const id = this.owner?.ctx.store.simulateRequest(kind, this.owner.ctx.prefs.hiddenAccounts);
    if (id) focusPermission(this.ctx, id);
    else this.ctx.announce(tr("No demo agents are available for this request."));
  }

  private demoButton(icon: string, label: string, text: string, kind: DemoPermissionKind): HTMLButtonElement {
    const button = iconButton(icon, label, () => this.simulateRequest(kind));
    button.append(h('span', { text, attrs: { 'aria-hidden': 'true' } }));
    return button;
  }
}
