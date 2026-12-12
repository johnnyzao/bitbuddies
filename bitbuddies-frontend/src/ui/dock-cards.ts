import { tr } from '../../../shared/i18n';
import type { AccountInfo, AgentInfo } from '../../../shared/types';
import { roomTheme } from '../art/theme';
import { bitbuddiesAppearance } from '../art/character/cast';
import { readDotAvatarPixels } from '../art/dot-avatar-pixels';
import { officeCharacterSprite } from '../art/office-portraits';
import { dotBody, dotStyleKey, type DotAppearance } from '../net/office-dot';
import { paintDotMark } from '../world/render/dot-mark';
import type { AgentNode, RoomGroup } from './model';
import { dockRoomPresence, type DotDockNode } from './dock-view';
import { h, KeyedList, setAttr, setHidden, setStyleVar, setText, setTitle } from './dom';
import { plural, shortPath } from './format';
import { ICONS } from './icons';
import { teamSeat } from './intelligence-hierarchy';
import { createAgentRow } from './rows';
import { createAccountMark, createProgress, updateAccountMark, updateProgress } from './widgets';

type AccountBadge = { id: string; account?: AccountInfo };
interface TerminalMark { open: boolean; interactive: boolean }
interface CardActions {
  roomSelected(id: string): boolean;
  openRoom(id: string): void;
  readOnly?: boolean;
  renameRoom(id: string, trigger: HTMLButtonElement, event: MouseEvent): void;
  dragRoom(id: string, trigger: HTMLButtonElement): void;
  dragAgent(node: HTMLElement, current: () => AgentInfo): void;
  account(id: string): AccountInfo | undefined;
  openAgent(id: string): void;
  paintAgent(row: HTMLButtonElement, actor: AgentInfo): void;
  terminal(actor: AgentInfo): TerminalMark | null;
  toggleTerminal(actor: AgentInfo, trigger: HTMLButtonElement): void;
}

class AgentCard {
  readonly el;
  private readonly row;
  private readonly terminal?: HTMLButtonElement;
  private readonly heading;
  private readonly project = h('span', { class: 'ui-room__path ui-dot__project', hidden: true });
  private readonly caption = h('span', { class: 'ui-subs__caption' });
  private readonly children;
  private readonly tree;
  private current: AgentInfo;

  constructor(node: AgentNode, private readonly actions: CardActions) {
    this.current = node.agent;
    this.row = createAgentRow(node.agent, actions.openAgent);
    if (!actions.readOnly) {
      const terminal = this.terminal = h('button', { type: 'button', class: 'ui-node__term', on: { click: event => {
        event.stopPropagation();
        actions.toggleTerminal(this.current, terminal);
      } } });
      terminal.innerHTML = ICONS.terminal;
    }
    this.heading = h('div', { class: 'ui-node__head' }, this.row, this.terminal);
    actions.dragAgent(this.heading, () => this.current);
    const list = h('ul', { class: 'ui-subs__list' });
    this.tree = h('div', { class: 'ui-subs', hidden: true }, this.caption, list);
    this.children = new KeyedList<AgentInfo>(list, {
      key: actor => actor.id,
      create: actor => h('li', { class: 'ui-subs__item' }, createAgentRow(actor, actions.openAgent, 'sm')),
      update: (item, actor) => actions.paintAgent(item.firstElementChild as HTMLButtonElement, actor),
    });
    this.el = h('li', { class: 'ui-node' }, this.heading, this.project, this.tree);
  }

  apply(node: AgentNode): void {
    const actor = this.current = node.agent;
    this.heading.dataset.id = actor.id;
    this.heading.dataset.room = actor.roomId;
    this.actions.paintAgent(this.row, actor);
    const terminal = this.terminal && this.actions.terminal(actor);
    if (this.terminal) setHidden(this.terminal, !terminal);
    if (terminal && this.terminal) {
      this.terminal.classList.toggle('is-on', terminal.open);
      this.terminal.classList.toggle('is-live', terminal.interactive);
      const tip = terminal.open ? tr("Close the terminal") : tr("Open {0}'s terminal ({1})", [actor.name, terminal.interactive ? tr("interactive") : tr("live")]);
      setTitle(this.terminal, tip);
      setAttr(this.terminal, 'aria-label', terminal.open ? tr("Close {0}'s terminal", [actor.name]) : tr("Open {0}'s terminal", [actor.name]));
    }

    this.children.sync(node.subs);
    setHidden(this.tree, node.subTotal < 1);
    if (node.subTotal) {
      const full = teamSeat(actor)?.orchestrator ? plural(node.subTotal, tr("agent"), tr("agents"))
        : plural(node.subTotal, tr("subagent"), tr("subagents"));
      setText(this.caption, node.subs.length === node.subTotal ? full : `${node.subs.length} de ${full}`);
    }
  }

  showProject(project: string): void {
    setText(this.project, project);
    setHidden(this.project, !project);
  }
}

/** The linked coordinator is pinned independently of the project cards. */
export class DockDotCard {
  readonly head: HTMLButtonElement;
  readonly tree: HTMLElement;
  private readonly name = h('span', { class: 'ui-room__name' });
  private readonly count = h('span', { class: 'ui-room__count' });
  private readonly mark = h('canvas', { class: 'ui-dot__mark', attrs: { width: '40', height: '40', 'aria-hidden': 'true' } });
  private portraitKey: string | undefined;
  private readonly agents: KeyedList<DotDockNode>;

  constructor(actions: CardActions, focus: () => void) {
    this.head = h('button', { type: 'button', class: 'ui-dot__head', hidden: true, on: { click: focus } },
      this.mark, h('span', { class: 'ui-dot__identity' }, this.name, h('span', { class: 'ui-room__path', text: tr("Reception") })), this.count);
    const list = h('ul', { class: 'ui-nodes' });
    this.tree = h('section', { class: 'ui-room ui-dot__children', hidden: true }, list);
    const cards = new WeakMap<HTMLElement, AgentCard>();
    const fixed = { ...actions, dragAgent: () => {} };
    this.agents = new KeyedList<DotDockNode>(list, {
      key: node => node.agent.id,
      create: node => {
        const card = new AgentCard(node, fixed);
        cards.set(card.el, card);
        return card.el;
      },
      update: (element, node) => {
        const card = cards.get(element)!;
        card.apply(node);
        card.showProject(node.project);
      },
    });
  }

  private paintPortrait(style?: DotAppearance): void {
    const key = dotStyleKey(style);
    if (key === this.portraitKey) return;
    this.portraitKey = key;
    const isSalazar = !style || style.kind === 'salazar';
    this.head.classList.toggle('has-personal-dot', !isSalazar);
    const ctx = this.mark.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 40, 40);
    if (isSalazar) { paintDotMark(ctx, 12, 12); return; }
    const face = style?.kind === 'imported' ? readDotAvatarPixels(style.pixels) : undefined;
    const appearance = bitbuddiesAppearance(13, dotBody(style) ?? { look: 'm' });
    const frame = officeCharacterSprite({ appearance, dotAvatar: face, dir: 'down', pose: 'stand', frame: 0 });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame.canvas, 2, 2, 20, 20, 0, 0, 40, 40);
  }

  update(name: string | null, nodes: DotDockNode[], appearance?: DotAppearance): void {
    setHidden(this.head, !name);
    setHidden(this.tree, !name || nodes.length === 0);
    setText(this.name, name ?? '');
    setText(this.count, String(nodes.length));
    setAttr(this.tree, 'aria-label', name);
    this.agents.sync(name ? nodes : []);
    if (name) this.paintPortrait(appearance);
  }
}

class RoomCard {
  readonly trigger;
  readonly el;
  private readonly name = h('span', { class: 'ui-room__name' });
  private readonly count = h('span', { class: 'ui-room__count' });
  private readonly path = h('span', { class: 'ui-room__path' });
  private readonly progress = createProgress(tr("Room task progress"));
  private readonly total = h('span', { class: 'ui-room__tasks-text' });
  private readonly tasks = h('span', { class: 'ui-room__tasks' }, this.progress, this.total);
  private readonly badges;
  private readonly agents;

  constructor(group: RoomGroup, private readonly actions: CardActions) {
    const roomId = group.room.id;
    const badges = h('span', { class: 'ui-room__accs' });
    const list = h('ul', { class: 'ui-nodes' });
    this.trigger = h('button', { type: 'button', class: 'ui-room__head', on: {
      click: () => actions.openRoom(roomId),
      contextmenu: event => actions.renameRoom(roomId, this.trigger, event as MouseEvent),
    }}, h('span', { class: 'ui-room__swatch', attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'ui-room__line' }, this.name, this.count, actions.readOnly ? null : badges),
      actions.readOnly ? null : this.path, actions.readOnly ? null : this.tasks);
    actions.dragRoom(roomId, this.trigger);
    if (Number.isFinite(group.room.seed)) setStyleVar(this.trigger, '--room', roomTheme(group.room.seed).accent);
    this.el = h('section', { class: 'ui-room', role: 'listitem' }, this.trigger, list);

    this.badges = new KeyedList<AccountBadge>(badges, {
      key: badge => badge.id, animate: false, create: () => createAccountMark('sm'),
      update: (chip, badge) => updateAccountMark(chip, badge.account, badge.account ? undefined : badge.id),
    });
    const cards = new WeakMap<HTMLElement, AgentCard>();
    this.agents = new KeyedList<AgentNode>(list, {
      key: node => node.agent.id,
      create: node => {
        const card = new AgentCard(node, actions);
        cards.set(card.el, card);
        return card.el;
      },
      update: (element, node) => cards.get(element)!.apply(node),
    });
  }

  apply(group: RoomGroup, visible: AgentNode[]): void {
    const { room, tasks } = group;
    const people = dockRoomPresence(group);
    const chosen = this.actions.roomSelected(room.id);
    const presence = plural(people, tr("agent"), tr("agents"));
    this.el.classList.toggle('is-empty', people === 0);
    this.trigger.classList.toggle('is-selected', chosen);
    setAttr(this.trigger, 'aria-label', tr("Room {0}, {1}", [room.name, presence]));
    setAttr(this.trigger, 'aria-current', chosen ? 'true' : null);
    setTitle(this.trigger, tr("{0}\nClick to view the room", [room.path]));
    setTitle(this.count, presence);
    setText(this.name, room.name);
    setText(this.count, String(people));
    setText(this.path, shortPath(room.path));
    if (!this.actions.readOnly) this.badges.sync(group.accounts.map(id => ({ id, account: this.actions.account(id) })));
    setHidden(this.tasks, tasks.total < 1);
    if (tasks.total) {
      setText(this.total, tr("{0}/{1} tasks", [tasks.completed, tasks.total]));
      updateProgress(this.progress, tasks.completed, tasks.total, tasks.inProgress);
    }
    this.agents.sync(visible);
  }
}

/** Reconciles the dock with one room model and an already-filtered set of agent groups. */
export class DockRoomList {
  private current: ReadonlyMap<string, AgentNode[]> = new Map();
  private readonly cards = new WeakMap<Element, RoomCard>();
  private readonly list;

  constructor(host: HTMLElement, actions: CardActions) {
    this.list = new KeyedList<RoomGroup>(host, {
      key: model => model.room.id,
      create: model => {
        const card = new RoomCard(model, actions);
        this.cards.set(card.el, card);
        return card.el;
      },
      update: (element, model) => this.cards.get(element)!.apply(model, this.current.get(model.room.id) ?? []),
    });
  }

  update(rooms: RoomGroup[], visible: ReadonlyMap<string, AgentNode[]>): void {
    this.current = visible;
    this.list.sync(rooms);
  }

  trigger(id: string): HTMLButtonElement | undefined {
    const row = this.list.get(id);
    return row && this.cards.get(row)?.trigger;
  }
}
