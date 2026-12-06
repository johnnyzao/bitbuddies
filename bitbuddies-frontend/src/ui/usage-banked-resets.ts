import { tr } from '../../../shared/i18n';
import type { BankedResetCredit, BankedResetsSnapshot, Provider } from '../../../shared/types';
import type { UiContext } from './context';
import { h, setHidden } from './dom';
import { formatCountdown, formatResetAt } from './format';

const LOW_USAGE_THRESHOLD = 35;
const CLAUDE_USAGE_URL = 'https://claude.ai/settings/usage';

type Feedback = { kind: 'ok' | 'err'; text: string };

export function formatExpiry(expiresAt: number | undefined, now: number): string {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= 0) {
    return tr('Does not expire');
  }
  if (expiresAt <= now) return tr('Expired');
  return tr('Expires {0} ({1})', [formatResetAt(expiresAt, now), formatCountdown(expiresAt, now)]);
}

export function outcomeMessage(outcome: string, remaining: number): Feedback {
  switch (outcome) {
    case 'reset':
      return {
        kind: 'ok',
        text: remaining > 0
          ? (remaining === 1
            ? tr('Banked reset applied. 1 reset left.')
            : tr('Banked reset applied. {0} resets left.', [remaining]))
          : tr('Banked reset applied. No resets left.'),
      };
    case 'nothingToReset':
      return { kind: 'err', text: tr('Nothing to reset right now.') };
    case 'noCredit':
      return { kind: 'err', text: tr('No banked reset credit available.') };
    case 'alreadyRedeemed':
      return { kind: 'err', text: tr('This banked reset was already used.') };
    default:
      return { kind: 'err', text: tr('Could not apply the banked reset.') };
  }
}

export class UsageBankedResets {
  readonly el = h('div', { class: 'ui-banked', hidden: true });
  private provider: Provider = 'claude';
  private fivePct: number | null = null;
  private loading = false;
  private applying = false;
  private error: string | null = null;
  private snapshot: BankedResetsSnapshot | null = null;
  private confirmingId: string | null = null;
  private feedback: Feedback | null = null;
  private requestSeq = 0;

  constructor(
    private readonly ctx: UiContext,
    private readonly onRefresh: (snapshot: BankedResetsSnapshot) => void,
  ) {}

  sync(provider: Provider, fivePct: number | null): void {
    const providerChanged = this.provider !== provider;
    this.provider = provider;
    this.fivePct = fivePct;
    if (providerChanged) {
      this.loading = false;
      this.applying = false;
      this.error = null;
      this.snapshot = null;
      this.confirmingId = null;
      this.feedback = null;
    }
    this.render();
  }

  onOpen(): void {
    if (this.provider !== 'codex') return;
    this.confirmingId = null;
    this.feedback = null;
    void this.load();
  }

  onClose(): void {
    this.confirmingId = null;
  }

  async load(): Promise<void> {
    if (this.provider !== 'codex') return;
    const seq = ++this.requestSeq;
    this.loading = true;
    this.error = null;
    this.render();
    const reply = await this.ctx.store.codexBankedResets();
    if (seq !== this.requestSeq || this.provider !== 'codex') return;
    this.loading = false;
    if (reply.data) {
      this.snapshot = reply.data;
      this.onRefresh(reply.data);
    } else {
      this.error = reply.error ?? tr('Could not load banked resets.');
    }
    this.render();
  }

  private async confirmUse(creditId?: string): Promise<void> {
    if (this.applying || this.provider !== 'codex') return;
    this.applying = true;
    this.feedback = null;
    this.render();
    const reply = await this.ctx.store.useCodexBankedReset(creditId);
    this.applying = false;
    this.confirmingId = null;
    if (reply.data) {
      if (reply.data.snapshot) {
        this.snapshot = reply.data.snapshot;
        this.onRefresh(reply.data.snapshot);
      }
      const remaining = this.snapshot?.availableCount ?? this.snapshot?.credits.length ?? 0;
      this.feedback = outcomeMessage(reply.data.outcome, remaining);
    } else {
      this.feedback = { kind: 'err', text: reply.error ?? tr('Could not apply the banked reset.') };
    }
    this.render();
  }

  private renderClaude(): void {
    this.el.className = 'ui-banked ui-banked--empty';
    const title = h('div', { class: 'ui-banked__title', text: tr('Banked resets') });
    const command = h('code', { class: 'ui-usage-setup__inline', text: '/limit-reset' });
    const link = h('a', {
      class: 'ui-banked__link',
      text: 'claude.ai/settings/usage',
      attrs: { href: CLAUDE_USAGE_URL, target: '_blank', rel: 'noopener noreferrer' },
    });
    const template = tr("Claude Code doesn't expose banked resets to the mod yet. Run {0} in a session or open {1}.", ['__CMD__', '__URL__']);
    const note = h('div', { class: 'ui-banked__sub' });
    for (const part of template.split(/(__CMD__|__URL__)/)) {
      if (part === '__CMD__') note.append(command);
      else if (part === '__URL__') note.append(link);
      else if (part) note.append(document.createTextNode(part));
    }
    this.el.replaceChildren(title, note);
  }

  private renderCreditRow(credit: BankedResetCredit | null, now: number): HTMLElement {
    const rowId = credit?.id ?? '__next__';
    const isConfirming = this.confirmingId === rowId;
    const titleText = credit?.title || tr('Codex banked reset');
    const expText = credit ? formatExpiry(credit.expiresAt, now) : tr('Next available credit');

    const top = h('div', { class: 'ui-banked__credit-top' },
      h('div', { class: 'ui-banked__credit-meta' },
        h('div', { class: 'ui-banked__credit-name', text: titleText }),
        h('div', { class: 'ui-banked__credit-exp', text: expText }),
      ),
    );
    if (!isConfirming) {
      const useBtn = h('button', {
        class: 'ui-banked__btn ui-banked__btn--action',
        type: 'button',
        text: tr('Use'),
      });
      useBtn.disabled = this.applying;
      useBtn.addEventListener('click', () => {
        this.confirmingId = rowId;
        this.feedback = null;
        this.render();
      });
      top.append(useBtn);
    }

    const children: HTMLElement[] = [top];
    if (isConfirming) {
      const confirmChildren: HTMLElement[] = [
        h('div', { class: 'ui-banked__confirm-title', text: tr('Confirm using this reset?') }),
      ];
      if (this.fivePct !== null && this.fivePct < LOW_USAGE_THRESHOLD) {
        confirmChildren.push(h('div', {
          class: 'ui-banked__warn',
          text: tr("You've only used {0}% of your 5 h window.", [Math.round(this.fivePct)]),
        }));
      }
      const cancelBtn = h('button', {
        class: 'ui-banked__btn ui-banked__btn--secondary',
        type: 'button',
        text: tr('Cancel'),
      });
      cancelBtn.disabled = this.applying;
      cancelBtn.addEventListener('click', () => {
        this.confirmingId = null;
        this.render();
      });

      const confirmBtn = h('button', {
        class: 'ui-banked__btn ui-banked__btn--action',
        type: 'button',
        text: this.applying ? tr('Applying…') : tr('Confirm'),
      });
      confirmBtn.disabled = this.applying;
      confirmBtn.addEventListener('click', () => {
        void this.confirmUse(credit?.id);
      });

      confirmChildren.push(h('div', { class: 'ui-banked__actions' }, cancelBtn, confirmBtn));
      children.push(h('div', { class: 'ui-banked__confirm' }, ...confirmChildren));
    }
    return h('div', { class: 'ui-banked__credit' }, ...children);
  }

  private renderCodex(): void {
    const now = this.ctx.now();
    if (this.loading && !this.snapshot) {
      this.el.className = 'ui-banked';
      this.el.replaceChildren(
        h('div', { class: 'ui-banked__loading', attrs: { 'aria-hidden': 'true' } }),
        h('div', { class: 'ui-banked__sub', text: tr('Loading banked resets…') }),
      );
      return;
    }

    if (this.error && !this.snapshot) {
      this.el.className = 'ui-banked';
      const retry = h('button', {
        class: 'ui-banked__btn ui-banked__btn--secondary',
        type: 'button',
        text: tr('Retry'),
      });
      retry.addEventListener('click', () => {
        void this.load();
      });
      this.el.replaceChildren(
        h('div', { class: 'ui-banked__banner ui-banked__banner--err', text: this.error }),
        h('div', { class: 'ui-banked__actions' }, retry),
      );
      return;
    }

    const available = this.snapshot?.credits.filter(credit => credit.status === 'available' || credit.status === 'unknown') ?? [];
    const count = Math.max(this.snapshot?.availableCount ?? 0, available.length);

    if (count === 0) {
      this.el.className = 'ui-banked ui-banked--empty';
      const nodes: HTMLElement[] = [
        h('div', { class: 'ui-banked__title' },
          document.createTextNode(tr('Banked resets') + ' '),
          h('span', { class: 'ui-banked__count ui-banked__count--zero', text: '0' }),
        ),
        h('div', { class: 'ui-banked__sub', text: tr('No banked resets available on this account.') }),
      ];
      if (this.feedback) {
        nodes.push(h('div', {
          class: `ui-banked__banner ui-banked__banner--${this.feedback.kind}`,
          text: this.feedback.text,
        }));
      }
      this.el.replaceChildren(...nodes);
      return;
    }

    this.el.className = 'ui-banked';
    const header = h('div', { class: 'ui-banked__row' },
      h('div', { class: 'ui-banked__title' },
        document.createTextNode(tr('Banked resets') + ' '),
        h('span', { class: 'ui-banked__count', text: String(count) }),
      ),
      h('span', { class: 'ui-banked__sub', text: tr('Choose one to use') }),
    );
    const list = h('div', { class: 'ui-banked__list' });
    if (available.length > 0) {
      for (const credit of available) list.append(this.renderCreditRow(credit, now));
    } else {
      list.append(this.renderCreditRow(null, now));
    }

    const nodes: HTMLElement[] = [header, list];
    if (this.feedback) {
      nodes.push(h('div', {
        class: `ui-banked__banner ui-banked__banner--${this.feedback.kind}`,
        text: this.feedback.text,
      }));
    }
    this.el.replaceChildren(...nodes);
  }

  private render(): void {
    const visible = this.provider === 'codex' || this.provider === 'claude';
    setHidden(this.el, !visible);
    if (!visible) return;
    if (this.provider === 'claude') this.renderClaude();
    else this.renderCodex();
  }
}
