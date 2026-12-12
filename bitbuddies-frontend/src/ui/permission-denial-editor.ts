import { tr } from '../../../shared/i18n';
import type { PermissionDecision } from '../../../shared/types';
import { ANSWER_OTHER_MAX, validOtherLength } from '../../../shared/answers';
import { h, setAttr, setHidden, setTitle } from './dom';

type Policy = {
  reasonRequired: boolean;
  interrupt: boolean;
  reasonHint: string;
  reasonLabel: string;
};

export function denialDecision(policy: Pick<Policy, 'reasonRequired' | 'interrupt'>, reason: string, checked: boolean): PermissionDecision | undefined {
  if (!validOtherLength(reason)) return;
  const message = reason.trim();
  if (policy.reasonRequired && message.length === 0) return;
  return {
    behavior: 'deny',
    ...(message.length > 0 && { message }),
    ...(policy.interrupt && checked && { interrupt: true }),
  };
}

export class PermissionDenialEditor {
  private readonly reason = h('textarea', {
    class: 'ui-perm__reason',
    attrs: {
      rows: 2,
      'aria-label': tr('Reason for denying (optional)'),
      placeholder: tr("Add an optional note to tell the agent what you want it to do instead."),
    },
  });
  private readonly warning = h('p', { class: 'ui-perm__status is-error', hidden: true, role: 'alert',
    text: tr('Shorten your answer to {0} characters. Your draft is still here.', [ANSWER_OTHER_MAX]) });
  private readonly interrupt = h('input', { type: 'checkbox', class: 'ui-perm__check' });
  private readonly checkbox = h('label', { class: 'ui-perm__check-row' }, this.interrupt,
    h('span', { text: tr("Pause the current work so you can give the agent new instructions.") }));
  private readonly confirm = h('button', { type: 'submit', class: 'ui-btn ui-perm__btn ui-perm__btn--deny' }, tr('Deny'));
  private readonly cancel: HTMLButtonElement;
  readonly el: HTMLFormElement;
  private policy: Policy = { reasonRequired: false, interrupt: true, reasonHint: '', reasonLabel: '' };

  constructor(expand: (open: boolean) => void, blocked: () => boolean, decide: (decision: PermissionDecision) => void) {
    this.blocked = blocked;
    this.cancel = h('button', { type: 'button', class: 'ui-btn ui-perm__btn', on: { click: () => expand(false) } }, tr('Cancel'));
    this.el = h('form', { class: 'ui-perm__deny', hidden: true },
      h('span', { class: 'bb-field' }, this.reason), this.warning, this.checkbox,
      h('div', { class: 'ui-perm__actions' }, this.confirm, this.cancel));

    this.reason.addEventListener('input', () => this.updateConfirm());
    this.el.addEventListener('submit', event => {
      event.preventDefault();
      const decision = denialDecision(this.policy, this.reason.value, this.interrupt.checked);
      if (decision) decide(decision);
      else this.focus();
    });
    this.el.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        expand(false);
      }
    });
  }

  private readonly blocked: () => boolean;

  update(policy: Policy, expanded: boolean): void {
    this.policy = policy;
    setHidden(this.el, !expanded);
    setHidden(this.checkbox, !policy.interrupt);
    setAttr(this.reason, 'placeholder', policy.reasonHint);
    setAttr(this.reason, 'aria-label', policy.reasonLabel);
    const disabled = this.blocked();
    for (const control of [this.reason, this.interrupt, this.cancel]) control.disabled = disabled;
    this.updateConfirm(disabled);
  }

  reset(): void {
    this.reason.value = '';
    this.interrupt.checked = false;
  }

  focus(): void { this.reason.focus(); }

  private updateConfirm(blocked = this.blocked()): void {
    const missing = this.policy.reasonRequired && this.reason.value.trim().length === 0;
    const invalid = !validOtherLength(this.reason.value);
    setHidden(this.warning, !invalid);
    setAttr(this.reason, 'aria-invalid', String(invalid));
    this.confirm.disabled = blocked || missing || invalid;
    setTitle(this.confirm, missing ? tr("Add a reason to send this refusal to Codex.") : '');
  }
}
