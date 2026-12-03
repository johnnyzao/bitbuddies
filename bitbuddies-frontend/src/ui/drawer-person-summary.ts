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
import { createAccountChip, createProviderTag, createStatusDot, updateAccountChip, updateProviderTag, updateStatusDot } from './widgets';

interface PersonSummaryFrame {
  agent: AgentInfo;
  current: boolean;
  project?: RoomInfo;
  account?: AccountInfo;
  status: AgentStatus;
  since: number;
  now: number;
}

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
  };
  private roomId: string | null = null;
  readonly heading: HTMLElement;
  readonly tail: readonly HTMLElement[];

  constructor(private readonly io: Pick<UiContext, 'world' | 'select' | 'focusSelection' | 'invalidate'>, editButton: HTMLElement) {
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
    const states = h('span', { class: 'ui-status__label' }, s.glyph, s.text, s.since);
    const controls = h('span', { class: 'ui-status__actions' }, s.follow, center);
    this.tail = [p.session, p.departed, h('div', { class: 'ui-status' }, states, controls)];
  }

  render({ agent, current, project, account, status, since, now }: PersonSummaryFrame): void {
    const { profile: p, identity: i, presence: s } = this;
    this.roomId = agent.roomId;
    const labels = agentProject(agent, project, account);
    const session = agent.title ?? '';
    const subtitle = labels.accountSubtitle ?? '';
    updateAvatar(p.portrait, agent, 'lg');
    setStyleVar(p.portrait, '--acc', account?.color ?? '#8b98b3');
    setVariant(p.role, 'ui-role--', agent.kind);
    updateAccountChip(i.badge, account, agent.account, agent.provider);
    updateProviderTag(i.provider, providerOf(agent), account?.name ?? '');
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
