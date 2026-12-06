import { tr } from '../../../shared/i18n';
import type { AccountInfo, AgentInfo, AgentStatus, RoomInfo } from '../../../shared/types';
import { createAvatarPlaceholder, updateAvatar } from './avatar';
import type { UiContext } from './context';
import { h, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom';
import { agentProject } from './drawer-agent-data';
import { formatClock, relativeTime } from './format';
import { ICONS } from './icons';
import { roleLabel, statusLabel } from './model';
import { providerOf } from './provider';
import { TerminalConfirmation } from './terminal-confirmation';
import { createAccountChip, createProviderTag, createStatusDot, updateAccountChip, updateProviderTag, updateStatusDot } from './widgets';

interface PersonSummaryFrame {
  agent: AgentInfo;
  current: boolean;
  project?: RoomInfo;
  account?: AccountInfo;
  status: AgentStatus;
  since: number;
  now: number;
  dismissAvailable?: boolean;
}

export type DrawerDismissHandler = (agent: AgentInfo) => Promise<boolean>;
type Dismissal = { pending: boolean; leftOffice: boolean };

export function drawerCenterButton(io: Pick<UiContext, 'focusSelection'>, subject: 'agent' | 'room'): HTMLButtonElement {
  const title = subject === 'agent' ? tr('Move the camera to the agent') : tr('Move the camera to the room');
  const button = h('button', { class: 'ui-btn', type: 'button', title });
  const iconHost = subject === 'agent' ? h('span', { attrs: { 'aria-hidden': 'true' } }) : button;
  iconHost.innerHTML = ICONS.center;
  if (iconHost !== button) button.append(iconHost);
  button.append(h('span', { text: tr('Center') }));
  button.addEventListener('click', () => io.focusSelection());
  return button;
}

export class DrawerPersonSummary {
  private readonly profile = {
    portrait: createAvatarPlaceholder('lg'),
    person: h('h2', { class: 'ui-hero__name' }),
    role: h('span', { class: 'ui-role' }),
    session: h('p', { class: 'ui-hero__title' }),
    departed: h('p', { class: 'ui-gone', hidden: true, text: tr('This agent has already left the office.') }),
  };
  private readonly identity = {
    badge: createAccountChip('md'),
    provider: createProviderTag('ui-prov--xs'),
    account: h('span', { class: 'ui-hero__acc-name' }),
    subtitle: h('span', { class: 'ui-hero__acc-email' }),
    projectText: h('span'),
    project: h('button', { type: 'button', class: 'ui-room-link' }),
  };
  private readonly presence = {
    glyph: createStatusDot(),
    text: h('span', { class: 'ui-status__text' }),
    since: h('span', { class: 'ui-status__since' }),
    follow: h('button', { class: 'ui-btn', type: 'button', title: tr('Camera follows the agent (F)'), attrs: { 'aria-pressed': 'false' } }),
    dismiss: h('button', {
      class: 'ui-btn ui-btn--dismiss',
      type: 'button',
      hidden: true,
    }),
    dismissLabel: h('span', { text: tr('Dismiss') }),
  };
  private readonly confirmation: TerminalConfirmation<string>;
  private roomId: string | null = null;
  private agent: AgentInfo | null = null;
  private agentStatus: AgentStatus = 'idle';
  private current = false;
  private dismissAvailable = false;
  private dismissal?: Dismissal;
  readonly heading: HTMLElement;
  readonly tail: readonly HTMLElement[];

  constructor(
    private readonly io: Pick<UiContext, 'world' | 'select' | 'focusSelection' | 'invalidate' | 'signal'>,
    editButton: HTMLElement | null,
    private readonly publicIdentity = false,
    private readonly onDismiss?: DrawerDismissHandler,
  ) {
    this.confirmation = new TerminalConfirmation(4000, () => io.invalidate());
    const p = this.profile;
    const i = this.identity;
    const s = this.presence;
    i.project.append(i.projectText);
    i.project.addEventListener('click', () => {
      if (this.roomId !== null) io.select({ type: 'room', id: this.roomId }, { focus: true });
    });
    const identity = h('div', { class: 'ui-hero__text' });
    identity.append(
      h('div', { class: 'ui-hero__line' }, p.person, editButton, p.role),
      h('div', { class: 'ui-hero__acc' }, i.badge, i.account, i.provider, i.subtitle),
      h('div', { class: 'ui-hero__where' }, h('span', { class: 'ui-muted', text: tr('Room') }), i.project),
    );
    this.heading = h('div', { class: 'ui-hero' }, p.portrait, identity);
    const glyph = h('span', { attrs: { 'aria-hidden': 'true' } });
    glyph.innerHTML = ICONS.follow;
    s.follow.append(glyph, h('span', { text: tr('Follow') }));
    s.follow.addEventListener('click', () => this.toggleFollow());
    const center = drawerCenterButton(io, 'agent');
    const dismissGlyph = h('span', { attrs: { 'aria-hidden': 'true' } });
    dismissGlyph.innerHTML = ICONS.dismiss;
    s.dismiss.append(dismissGlyph, s.dismissLabel);
    s.dismiss.addEventListener('click', () => void this.triggerDismiss());
    const listenerOpts = io.signal ? { signal: io.signal } : undefined;
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.agent && this.confirmation.isArmed(this.agent.id)) {
        this.confirmation.reset();
        this.io.invalidate();
      }
    }, listenerOpts);
    document.addEventListener('click', (event) => {
      if (this.agent && this.confirmation.isArmed(this.agent.id) && event.target instanceof Node && !s.dismiss.contains(event.target)) {
        this.confirmation.reset();
        this.io.invalidate();
      }
    }, listenerOpts);
    const states = h('span', { class: 'ui-status__label' }, s.glyph, s.text, s.since);
    const controls = h('span', { class: 'ui-status__actions' }, s.follow, center, s.dismiss);
    this.tail = [p.session, p.departed, h('div', { class: 'ui-status' }, states, controls)];
  }

  render({ agent, current, project, account, status, since, now, dismissAvailable = false }: PersonSummaryFrame): void {
    const { profile: p, identity: i, presence: s } = this;
    if (this.agent?.id !== agent.id) {
      this.confirmation.reset();
      this.dismissal = undefined;
    }
    this.agent = agent;
    this.agentStatus = status;
    this.current = current;
    this.dismissAvailable = dismissAvailable && !!this.onDismiss;
    // Office presence and the dismissal response can arrive in either order.
    if (this.dismissAvailable && this.dismissal) {
      if (!current) this.dismissal.leftOffice = true;
      else if (this.dismissal.leftOffice) this.dismissal = undefined;
    }
    this.roomId = agent.roomId;
    const labels = agentProject(agent, project, account);
    const session = agent.title ?? '';
    const subtitle = labels.accountSubtitle ?? '';
    updateAvatar(p.portrait, agent, 'lg');
    setStyleVar(p.portrait, '--acc', account?.color ?? '#8b98b3');
    setVariant(p.role, 'ui-role--', agent.kind);
    setHidden(i.badge, this.publicIdentity);
    if (!this.publicIdentity) updateAccountChip(i.badge, account, agent.account, agent.provider);
    if (this.publicIdentity && !agent.provider) setHidden(i.provider, true);
    else {
      setHidden(i.provider, false);
      updateProviderTag(i.provider, providerOf(agent), account?.name ?? '');
    }
    updateStatusDot(s.glyph, status);
    for (const [node, label] of [
      [p.person, agent.name], [p.role, roleLabel(agent)], [p.session, session], [i.account, account?.name ?? agent.account],
      [i.subtitle, subtitle], [i.projectText, labels.projectTitle], [s.text, statusLabel(status)], [s.since, relativeTime(since, now)],
    ] as const) setText(node, label);
    setHidden(p.departed, current);
    setHidden(p.session, !session);
    setHidden(i.subtitle, !subtitle);
    setTitle(p.session, session);
    setTitle(i.project, labels.projectHint);
    setTitle(s.since, tr('Since {0}', [formatClock(since)]));
    this.followAppearance(this.io.world.getOptions().followSelected);
    this.renderDismiss();
  }

  private renderDismiss(): void {
    const { dismiss, dismissLabel } = this.presence;
    const visible = this.dismissAvailable && (this.current || !!this.dismissal);
    setHidden(dismiss, !visible);
    if (!visible) {
      this.confirmation.reset();
      return;
    }
    const armed = !!this.agent && this.confirmation.isArmed(this.agent.id);
    dismiss.disabled = !!this.dismissal;
    dismiss.classList.toggle('is-danger', armed);
    setTitle(dismiss, this.dismissal ? '' : tr('Dismiss this session from the office. Reopen it from history or resume it in the terminal.'));
    if (this.dismissal?.pending) setAttr(dismiss, 'aria-busy', 'true');
    else dismiss.removeAttribute('aria-busy');
    setText(
      dismissLabel,
      this.dismissal
        ? (this.dismissal.pending ? tr('Dismissing…') : tr('Dismissed'))
        : armed
          ? (this.agentStatus === 'working' ? tr('End active?') : tr('Confirm?'))
          : tr('Dismiss'),
    );
  }

  private async triggerDismiss(): Promise<void> {
    const agent = this.agent;
    if (!agent || !this.onDismiss || !this.dismissAvailable || !this.current || this.dismissal) return;
    if (!this.confirmation.accept(agent.id)) return;
    const dismissal: Dismissal = { pending: true, leftOffice: false };
    this.dismissal = dismissal;
    this.renderDismiss();
    this.io.invalidate();
    let dismissed = false;
    try {
      dismissed = await this.onDismiss(agent);
    } finally {
      if (this.dismissal === dismissal) {
        if (dismissed) dismissal.pending = false;
        else this.dismissal = undefined;
        this.renderDismiss();
        this.io.invalidate();
      }
    }
  }

  toggleFollow(): void {
    const { world, focusSelection, invalidate } = this.io;
    world.setOptions({ followSelected: !world.getOptions().followSelected });
    this.followAppearance(world.getOptions().followSelected);
    if (this.roomId !== null) focusSelection();
    invalidate();
  }

  private followAppearance(selected: boolean): void {
    const button = this.presence.follow;
    setAttr(button, 'aria-pressed', String(selected));
    button.classList.toggle('is-on', selected);
  }
}
