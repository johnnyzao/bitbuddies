import type { AgentInfo, FeedItem } from '../../../shared/types';
import { createAvatar, createAvatarPlaceholder, updateAvatar } from './avatar';
import type { OfficeViewContext } from './context';
import { h, KeyedList, setAttr, setHidden, setText, setTitle } from './dom';
import { formatClock } from './format';
import { shellDoneKind } from './model';
import { createProjectIcon, paintProjectIcon } from './project-icons';
import { createAccountMark, updateAccountMark } from './widgets';

export type FeedAgentMeta = Pick<AgentInfo, 'seed' | 'look' | 'kind' | 'account' | 'parts'>;
type Location = Pick<FeedItem, 'agentId' | 'roomId'>;
type FeedRowPorts = {
  describe(event: FeedItem): string;
  appearance(agent: string, initial: boolean): FeedAgentMeta | undefined;
  account(event: FeedItem): string | undefined;
};

function cell<K extends 'span' | 'time'>(tag: K, role?: string) {
  const node = h(tag, role ? { class: 'ui-feed__' + role } : {});
  return { node, write(value: string) { setText(node, value); } };
}

function mountRow(meta: FeedAgentMeta | undefined) {
  const at = cell('time', 'time');
  const head = meta ? createAvatar(meta, 'xs') : createAvatarPlaceholder('xs');
  const author = cell('span', 'who');
  const badge = createAccountMark('sm');
  const project = cell('span');
  const symbol = createProjectIcon();
  const icon = cell('span', 'icon');
  icon.node.ariaHidden = 'true';
  const label = cell('span', 'text');
  const button = h('button', { class: 'ui-feed__row', type: 'button' },
    at.node, head, author.node, badge, h('span', { class: 'ui-feed__room' }, symbol, project.node), icon.node, label.node);
  return { button, element: h('li', { class: 'ui-feed__item' }, button), at, head, author, badge, project, symbol, icon, label };
}

export function attachFeedRows(list: HTMLElement, ctx: OfficeViewContext, io: FeedRowPorts) {
  const byButton = new WeakMap<Element, Location>();
  const slots = new WeakMap<HTMLElement, ReturnType<typeof mountRow>>();

  list.addEventListener('click', event => {
    const hit = event.target instanceof Element ? event.target.closest('.ui-feed__row') : null;
    const location = hit ? byButton.get(hit) : undefined;
    if (!location) return;
    const actor = ctx.agent(location.agentId);
    if (actor) ctx.select({ type: 'agent', id: location.agentId }, { focus: true });
    else if (ctx.store.room(location.roomId)) ctx.select({ type: 'room', id: location.roomId }, { focus: true });
  });

  return new KeyedList<FeedItem>(list, {
    key: event => event.id,
    create(event) {
      const row = mountRow(io.appearance(event.agentId, true));
      slots.set(row.element, row);
      byButton.set(row.button, { agentId: event.agentId, roomId: event.roomId });
      return row.element;
    },
    update(element, event) {
      const row = slots.get(element)!;
      const { at, icon, detail } = event.activity;
      const social = event.id.startsWith('social:');
      const stamp = formatClock(at);
      const description = io.describe(event);
      const account = io.account(event);
      const appearance = io.appearance(event.agentId, false);
      if (appearance) updateAvatar(row.head, appearance, 'xs');

      row.at.write(stamp);
      setAttr(row.at.node, 'datetime', new Date(at).toISOString());
      row.author.write(event.agentName);
      row.project.write(event.roomName);
      row.icon.write(icon);
      row.label.write(description);
      paintProjectIcon(row.symbol, social ? undefined : ctx.projectIcons?.forRoom(event.roomId));
      setHidden(row.symbol, social);
      updateAccountMark(row.badge, account ? ctx.account(account) : undefined, account ?? '');
      setHidden(row.badge, !account);

      const completion = shellDoneKind(event.activity);
      const flags = {
        'is-error': Boolean(event.activity.error),
        'is-social': social,
        'is-shell-ok': completion === 'ok',
        'is-shell-fail': completion === 'fail',
        'is-gone': !ctx.agent(event.agentId),
      };
      for (const [name, on] of Object.entries(flags)) element.classList.toggle(name, on);
      const heading = stamp + ' · ' + event.agentName + ' em ' + event.roomName;
      setTitle(row.button, [heading, description, ...(detail ? [detail] : [])].join('\n'));
    },
  });
}
