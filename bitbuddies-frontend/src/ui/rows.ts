// Agent line (avatar, name, account, paper, status and activity), used in the sidebar and drawer.
import type { AccountInfo, AgentInfo } from '../../../shared/types';
import { createAvatar, updateAvatar, type AvatarSize } from './avatar';
import { h, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom';
import { teamRole, teamSeat } from './intelligence-hierarchy';
import { readAgentRow } from './agent-row-reading';
import {
  createAccountMark,
  createActivityLine,
  createRoleBadge,
  createStatusDot,
  updateAccountMark,
  updateActivityLine,
  updateRoleBadge,
  updateShellActivityLine,
  updateStatusDot,
} from './widgets';
import { tr } from '../../../shared/i18n';

export interface AgentRowFrame {
  actor: AgentInfo;
  account?: AccountInfo;
  time: number;
  office?: readonly AgentInfo[];
  current?: boolean;
  live?: boolean;
}

const writers = new WeakMap<HTMLElement, (frame: AgentRowFrame) => void>();

export function createAgentRow(first: AgentInfo, pick: (id: string) => void, scale: AvatarSize = 'md'): HTMLButtonElement {
  const portrait = createAvatar(first, scale);
  const providerChip = createAccountMark('sm');
  const roleChip = createRoleBadge();
  const stateDot = createStatusDot();
  const actorLabel = h('span', { class: 'ui-agent__name' });
  const ageLabel = h('span', { class: 'ui-agent__since', hidden: true });
  const headline = h('span', { class: 'ui-agent__top' }, actorLabel, providerChip, ageLabel, roleChip);
  const activityTitle = h('span', { class: 'ui-agent__task', hidden: true });
  const activityLine = createActivityLine();
  const completion = h('span', { class: 'ui-agent__ready', hidden: true, text: tr("No action needed") });
  const details = h('span', { class: 'ui-agent__main' }, headline, activityTitle, activityLine, completion);
  const row = h('button', { class: 'ui-agent', type: 'button' }, portrait, details, stateDot);
  let bound = first.id;
  row.dataset.id = bound;
  row.addEventListener('click', () => pick(bound));
  writers.set(row, frame => {
    const { actor, account, time, office = [], current = false, live = false } = frame;
    const view = readAgentRow(actor, account, time, office, live);
    bound = actor.id;
    row.dataset.id = bound;
    setText(actorLabel, actor.name);
    updateAvatar(portrait, actor, scale);
    const role = teamRole(actor);
    if (role) {
      setVariant(roleChip, 'ui-role--', teamSeat(actor)?.orchestrator ? 'orchestrator' : 'sub');
      setText(roleChip, role);
      setTitle(roleChip, role);
    } else updateRoleBadge(roleChip, actor);
    updateAccountMark(providerChip, account, actor.account, actor.provider);
    setStyleVar(row, '--acc', account?.color ?? '#8b98b3');
    setText(activityTitle, view.task);
    setTitle(activityTitle, view.task);
    setHidden(activityTitle, !view.task);
    setText(ageLabel, view.subtitle?.label ?? '');
    setTitle(ageLabel, view.subtitle?.details ?? '');
    setHidden(ageLabel, !view.subtitle);
    setHidden(roleChip, !!view.subtitle);
    updateStatusDot(stateDot, view.presence);
    setVariant(row, 'is-', view.presence);
    if (view.waiter) updateShellActivityLine(activityLine, view.waiter, time);
    else updateActivityLine(activityLine, view.activity, view.fallback);
    setHidden(completion, !view.done);
    row.classList.toggle('is-selected', current);
    setAttr(row, 'aria-current', current ? 'true' : null);
    setAttr(row, 'aria-label', view.spoken);
  });
  return row;
}

export function updateAgentRow(row: HTMLElement, frame: AgentRowFrame): void {
  writers.get(row)?.(frame);
}
