import type { AgentSocial } from '../world/api';
import type { UiContext } from './context';
import { formatCoins, formatCoinDelta } from '../world/social/wallet';
import { h, setAttr, setHidden, setText, setTitle } from './dom';
import { mountSocialProfileLists, recordText } from './social-profile-lists';
export { recordText } from './social-profile-lists';
import { coinIcon } from './coin';
import { tr } from '../../../shared/i18n';

export class SocialSection {
  readonly el: HTMLElement;
  private balance: HTMLElement;
  private extra: HTMLElement;
  private doing: HTMLElement;
  private coins: HTMLElement;
  private earned: HTMLElement;
  private earnedText: HTMLElement;
  private record: HTMLElement;
  private readonly profile: ReturnType<typeof mountSocialProfileLists>;
  private phrase: HTMLElement;

  constructor(private ctx: UiContext) {
    const title = h('h3', { class: 'ui-sec__title', text: tr("Social life") });
    this.extra = h('span', { class: 'ui-social__balance-number' });
    this.balance = h('span', { class: 'ui-sec__extra ui-social__balance', role: 'group' }, coinIcon(18), this.extra);
    this.doing = h('p', { class: 'ui-social__doing' });
    this.coins = h('strong', { class: 'ui-social__coins' });
    this.earnedText = h('span');
    this.earned = h('span', { class: 'ui-social__earned', role: 'group' }, coinIcon(14), this.earnedText);
    this.record = h('span', { class: 'ui-social__record' });
    this.profile = mountSocialProfileLists(id => ctx.select({ type: 'agent', id }, { focus: true }));
    this.phrase = h('p', { class: 'ui-social__phrase' });
    const wallet = h(
      'div',
      { class: 'ui-social__wallet' },
      coinIcon(30),
      h('div', { class: 'ui-social__wallet-body' }, h('div', { class: 'ui-social__wallet-line' }, this.coins, this.record), this.earned),
    );
    setTitle(wallet, tr("Your balance in coins is saved in this browser. Earn 10 for each completed task and 5 for each fulfilled request."));
    this.el = h(
      'section',
      { class: 'ui-sec ui-social' },
      h('div', { class: 'ui-sec__head' }, title, this.balance),
      this.doing,
      wallet,
      this.profile.traits,
      this.phrase,
      this.profile.friends,
      this.profile.rivals,
      this.profile.statements,
    );
  }

  /** Update with the `id` agent ; disappear when the world doesn't know about it (it's already gone, or ancient world). */
  render(id: string, now: number): void {
    const s: AgentSocial | null = this.ctx.world.social?.(id) ?? null;
    setHidden(this.el, !s);
    if (!s) return;
    setText(this.extra, String(s.coins));
    setAttr(this.balance, 'aria-label', formatCoins(s.coins));
    setText(this.doing, s.doing ?? '');
    setHidden(this.doing, !s.doing);
    setText(this.coins, formatCoins(s.coins));
    setText(this.record, recordText(s.wins, s.losses));
    setText(this.earnedText, tr("{0} earned working", [formatCoinDelta(s.earned)]));
    setAttr(this.earned, 'aria-label', tr("{0} earned working", [formatCoins(s.earned)]));
    setText(this.phrase, tr("Catchphrase: “{0}”", [s.catchphrase]));

    this.profile.update(s, now);
  }
}
