// Account quota badges and their 5-hour and weekly details. Never present unknown usage as zero.
import type { AccountInfo, BankedResetsSnapshot } from '../../../shared/types';
import type { UiContext } from './context';
import { h, iconButton, KeyedList, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom';
import { factPair } from './fact-pair';
import { readUsageCard } from './usage-card-model';
import { UsageBankedResets } from './usage-banked-resets';
import { UsageCircuit } from './usage-circuit';
import { ICONS } from './icons';
import { updateUsagePortrait } from './usage-portrait';
import { tr } from '../../../shared/i18n';
import './usage-cards.css';
import './usage-circuit.css';

export { cardState, codexUsageNote, showsUsageAge, sourceLabel, SOURCE_LABEL, usageMessage, usageSubtitle } from './usage-card-model';
export type { CardState } from './usage-card-model';

// Ordered by the preferred way to connect a Claude Code quota feed.
export const USAGE_SETUP_STEPS: readonly [string, string][] = [
  [
    'npm run mod:install',
    tr("Recommended: installs the BitBuddies mod in Claude Code (2.1.287 or newer), which streams 5 h and weekly usage live. Run it in the BitBuddies folder, on the computer where Claude Code runs; in sessions already open, `/reload-plugins`."),
  ],
  [
    'npm run usage:install',
    tr("For Claude Code before 2.1.287, use the status-line setup to receive usage updates while agents are active."),
  ],
  ['/usage', tr("For a one-off reading, run `/usage` in Claude Code on this account. The card keeps that reading until you ask for another.")],
];

/** Text with `assim` snippets as code. */
export function richText(text: string): Node[] {
  return text.split('`').map((part, i) => (i % 2 ? h('code', { class: 'ui-usage-setup__inline', text: part }) : document.createTextNode(part)));
}

interface CardRefs {
  accountId: string;
  chip: HTMLElement;
  tip: HTMLElement;
  tipChip: HTMLElement;
  circuit: UsageCircuit;
  banked: UsageBankedResets;
  summary: HTMLButtonElement;
  tipTitle: HTMLElement;
  tipSubtitle: HTMLElement;
  tipRows: HTMLElement;
  tipNote: HTMLElement;
  tipSetup: HTMLElement;
}

const POPOVER_MAX_WIDTH = 380;
const POPOVER_GAP = 8;
const POPOVER_EDGE = 12;

export function placeQuotaPopover(
  anchor: Pick<DOMRect, 'left' | 'width' | 'bottom'>,
  viewportWidth: number,
  edge = POPOVER_EDGE,
): { top: number; left: number; originX: number } {
  const width = Math.min(POPOVER_MAX_WIDTH, Math.max(0, viewportWidth - edge * 2));
  const maxLeft = Math.max(edge, viewportWidth - width - edge);
  const center = anchor.left + anchor.width / 2;
  const left = Math.round(Math.max(edge, Math.min(center - width / 2, maxLeft)));
  const originX = Math.round(Math.max(16, Math.min(Math.max(16, width - 16), center - left)));
  return {
    top: Math.round(anchor.bottom + POPOVER_GAP),
    left,
    originX,
  };
}

let tipSeq = 0;
type QuotaTick = { account: AccountInfo; time: number };

function syncRows(dl: HTMLElement, rows: [string, string][]): void {
  while (dl.children.length > rows.length) dl.lastElementChild!.remove();
  for (const [position, [label, value]] of rows.entries()) {
    let row = dl.children[position];
    if (!row) {
      row = factPair().row;
      dl.append(row);
    }
    setText(row.children[0], label);
    setText(row.children[1], value);
  }
}

export function createUsageSetup(): HTMLElement {
  const steps = h('ol', { class: 'ui-usage-setup' });
  for (const [command, description] of USAGE_SETUP_STEPS) {
    const example = h('code', { class: 'ui-usage-setup__cmd', text: command });
    const caption = h('span');
    caption.append(...richText(description));
    steps.append(h('li', {}, example, caption));
  }
  return steps;
}

export class UsageCards {
  readonly el = h('div', { class: 'ui-usage on-call-usage is-empty', role: 'group', attrs: { 'aria-label': tr("Usage by account") } });
  private readonly refs = new WeakMap<HTMLElement, CardRefs>();
  private readonly codexOverrides = new Map<string, BankedResetsSnapshot>();
  private readonly cards = new KeyedList<QuotaTick>(this.el, {
    key: ({ account }) => account.id,
    create: () => this.createCard(),
    update: (element, tick) => this.updateCard(element, tick),
  });

  constructor(private readonly ctx: UiContext) {}

  private applyOverride(account: AccountInfo): AccountInfo {
    const fresh = this.codexOverrides.get(account.id);
    if (!fresh || (!fresh.fiveHour && !fresh.sevenDay)) return account;
    if (account.usage && account.usage.fetchedAt > fresh.fetchedAt) {
      this.codexOverrides.delete(account.id);
      return account;
    }
    return {
      ...account,
      usageStatus: 'ok',
      usage: {
        ...(account.usage ?? { source: 'codex', fetchedAt: fresh.fetchedAt }),
        source: 'codex',
        noQuota: false,
        fiveHour: fresh.fiveHour ?? account.usage?.fiveHour,
        sevenDay: fresh.sevenDay ?? account.usage?.sevenDay,
        fetchedAt: fresh.fetchedAt,
      },
    };
  }

  render(): void {
    const time = this.ctx.now();
    const batch = this.ctx.store.snapshot?.accounts?.map(account => ({ account: this.applyOverride(account), time })) ?? [];
    this.cards.sync(batch);
    const count = batch.length;
    this.el.classList.toggle('is-empty', !count);
    setStyleVar(this.el, '--count', String(count));
  }

  private createCard(): HTMLElement {
    const tipId = `ui-usage-tip-${++tipSeq}`;
    const chip = h('span', { class: 'ui-usage-card__portrait', attrs: { 'aria-hidden': 'true' } });
    const tipChip = h('span', { class: 'ui-usage-card__portrait ui-quota-card__icon', attrs: { 'aria-hidden': 'true' } });
    const tipTitle = h('div', { class: 'ui-usage-tip__title', attrs: { id: `${tipId}-title` } });
    const tipSubtitle = h('p', { class: 'ui-quota-card__subtitle' });
    const tipRows = h('dl', { class: 'ui-facts ui-facts--reading' });
    const tipNote = h('p', { class: 'ui-usage-tip__note' });
    const tipSetup = h('div', { class: 'ui-usage-tip__setup' }, h('p', { class: 'ui-usage-tip__setup-title', text: tr("How to get live usage") }), createUsageSetup());
    const details = h('details', { class: 'ui-quota-card__details' }, h('summary', { text: tr('Details') }), tipRows, tipSetup);
    const circuit = new UsageCircuit();
    let cardRef: CardRefs | undefined;
    const banked = new UsageBankedResets(this.ctx, (snapshot) => {
      if (cardRef?.accountId && (snapshot.fiveHour || snapshot.sevenDay)) {
        this.codexOverrides.set(cardRef.accountId, snapshot);
        this.render();
      }
    });
    const summary = h('button', {
      class: 'ui-usage-card__summary', type: 'button', attrs: { popovertarget: tipId, 'aria-controls': tipId, 'aria-expanded': 'false' },
    });
    const close = iconButton(ICONS.close, tr('Close'), () => {
      tip.hidePopover();
      summary.focus({ preventScroll: true });
    }, 'ui-quota-card__close');
    const head = h('div', { class: 'ui-quota-card__head' }, tipChip, h('div', {}, tipTitle, tipSubtitle), close);
    const tip = h('div', { class: 'ui-usage-tip ui-quota-card', role: 'region', attrs: { id: tipId, popover: 'auto', 'aria-labelledby': tipTitle.id } }, head, circuit.el, banked.el, tipNote, details);
    const card = h('div', { class: 'ui-usage-card' }, chip, tip, summary);
    const positionTip = () => {
      const { top, left, originX } = placeQuotaPopover(card.getBoundingClientRect(), window.innerWidth);
      setStyleVar(tip, '--quota-top', `${top}px`);
      setStyleVar(tip, '--quota-left', `${left}px`);
      setStyleVar(tip, '--quota-origin-x', `${originX}px`);
    };
    tip.addEventListener('beforetoggle', (event) => {
      if ((event as ToggleEvent).newState === 'open') {
        details.open = false;
        positionTip();
        window.addEventListener('resize', positionTip);
        circuit.open(tip);
        banked.onOpen();
      } else {
        window.removeEventListener('resize', positionTip);
        circuit.close();
        banked.onClose();
      }
    });
    tip.addEventListener('toggle', () => setAttr(summary, 'aria-expanded', String(tip.matches(':popover-open'))));
    cardRef = { accountId: '', chip, tip, tipChip, circuit, banked, summary, tipTitle, tipSubtitle, tipRows, tipNote, tipSetup };
    this.refs.set(card, cardRef);
    return card;
  }

  private updateCard(card: HTMLElement, { account, time }: QuotaTick): void {
    const elements = this.refs.get(card)!;
    elements.accountId = account.id;
    const quota = readUsageCard(account, time);
    setAttr(card, 'data-provider', quota.provider);
    setAttr(elements.chip, 'data-account-key', account.short);
    setVariant(card, 'is-', quota.state);
    updateUsagePortrait(card, elements.chip, quota.provider);
    updateUsagePortrait(elements.tip, elements.tipChip, quota.provider);

    setAttr(elements.summary, 'aria-label', quota.label);
    setTitle(elements.summary, quota.title);
    setText(elements.tipTitle, quota.name);
    setText(elements.tipSubtitle, quota.subtitle);
    syncRows(elements.tipRows, quota.facts);
    setText(elements.tipNote, quota.note);
    setHidden(elements.tipNote, quota.note === '');
    setHidden(elements.tipSetup, !quota.showSetup);
    elements.circuit.update(
      quota.five.view,
      quota.week.view,
      quota.five.resetLabel,
      quota.week.resetLabel,
      quota.primaryGroupLabel,
      quota.groups,
    );
    elements.banked.sync(quota.provider, quota.five.view?.pct ?? null);
  }
}
