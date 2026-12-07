// Floating hint of the character under the cursor: accompanies the character frame by frame.
import type { UiComponent, UiContext } from './context';
import { h, setHidden, setText, setVariant } from './dom';
import { hoverAgent, hoverCoordinates } from './hover-agent-view';
import { HoverMotion } from './hover-motion';
import './agent-tip.css';
import { providerOf } from './provider';
import {
  createAccountChip,
  createActivityLine,
  createProviderTag,
  createStatusDot,
  updateAccountChip,
  updateActivityLine,
  updateProviderTag,
  updateShellActivityLine,
  updateStatusDot,
} from './widgets';

function tipCard() {
  const identity = {
    name: h('strong', { class: 'ui-tip__name' }),
    chip: createAccountChip('sm'),
    provider: createProviderTag('ui-prov--xs'),
  };
  const state = {
    dot: createStatusDot(),
    label: h('span', { class: 'ui-tip__status' }),
    since: h('span', { class: 'ui-tip__since' }),
  };
  const task = h('div', { class: 'ui-tip__task', hidden: true });
  const mood = h('div', { class: 'ui-tip__mood', hidden: true });
  const activity = createActivityLine();
  const el = h('div', { class: 'ui-tip', attrs: { 'aria-hidden': 'true' } });
  el.append(
    h('div', { class: 'ui-tip__top' }, ...Object.values(identity)),
    task,
    h('div', { class: 'ui-tip__line' }, ...Object.values(state)),
    activity, mood,
  );
  return { el, identity, state, task, mood, activity };
}

export class HoverTip implements UiComponent {
  private readonly card = tipCard();
  readonly el = this.card.el;
  private id: string | null = null;
  private readonly motion = new HoverMotion({
    enqueue: job => requestAnimationFrame(job),
    discard: id => cancelAnimationFrame(id),
  }, id => this.positionCard(id));
  constructor(private ctx: UiContext) {
    ctx.world.onHover(id => this.setTarget(id));
  }

  private setTarget(id: string | null): void {
    if (id === this.id) return;
    this.id = id;
    if (id) this.render();
    else this.el.classList.remove('is-visible');
    this.motion.follow(this.id);
  }

  private positionCard(target: string): void {
    const anchor = this.ctx.world.screenPositionOf(target);
    this.el.classList.toggle('is-visible', !!anchor);
    if (anchor) {
      const { x, y } = hoverCoordinates(anchor, { width: this.el.offsetWidth, height: this.el.offsetHeight }, { width: innerWidth, height: innerHeight });
      const placement = `translate3d(${x}px, ${y}px, 0px)`;
      if (this.el.style.transform !== placement) this.el.style.transform = placement;
    }
  }

  render(): void {
    if (!this.id) return;
    const a = this.ctx.agent(this.id);
    if (!a) {
      this.setTarget(null);
      return;
    }
    const { identity, state, task, activity, mood } = this.card;
    setText(identity.name, a.name);
    updateAccountChip(identity.chip, this.ctx.account(a.account), a.account, a.provider);
    updateProviderTag(identity.provider, providerOf(a));
    const now = this.ctx.now();
    const view = hoverAgent(a, this.ctx.store.snapshot?.agents ?? [], now);
    updateStatusDot(state.dot, view.status);
    setText(state.label, view.phase);
    setVariant(this.el, 'is-', view.status);
    setHidden(task, !view.title);
    if (view.title) setText(task, view.title);
    setText(state.since, view.since);
    if (view.command) updateShellActivityLine(activity, view.command, now);
    else updateActivityLine(activity, view.activity, view.fallback);
    setHidden(mood, !view.command);
    if (view.mood) setText(mood, view.mood);
  }
}
