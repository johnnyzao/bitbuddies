import { tr } from '../../../shared/i18n';
import type { CodexTab } from './codex-workspace';
import { h, setHidden, setText } from './dom';
import { ChoiceMenu } from './component-motion';
import { formatElapsed } from './format';

export class CodexReview {
  readonly el = h('div', { class: 'cp-review', hidden: true });
  private reviewKey = '';
  private readonly time = h('small');

  constructor(private act: (tab: string, action: 'decision', data: object) => Promise<unknown>) {}

  clear(): void {
    this.reviewKey = '';
    this.el.replaceChildren();
  }

  render(tab: CodexTab, ready: boolean, now: number): void {
    const intervention = tab.intervention;
    const key = intervention ? `${tab.id}:${intervention.id}` : '';
    if (key !== this.reviewKey) {
      this.reviewKey = key;
      this.el.replaceChildren();
      if (intervention) {
        const { id, title, detail, questions } = intervention;
        const heading = title === 'Approve this command?' ? tr('Approve this command?')
          : title === 'Approve these file changes?' ? tr('Approve these file changes?')
          : title === 'Codex asked a question' ? tr('Codex asked a question') : title;
        const form = h('form', {}, h('strong', { text: heading }));
        if (detail) form.append(h('p', { text: detail }));
        const fields = questions.map((question, index) => {
          if (question.options.length && !question.other) {
            const menu = new ChoiceMenu(
              `cp-review-q-${index}`,
              question.label,
              [
                { value: '', label: tr("Choose an option") },
                ...question.options.map(option => ({ value: option, label: option })),
              ],
              () => {},
            );
            menu.setValue('');
            form.append(h('div', { class: 'cp-review-field' }, h('span', { text: question.label }), menu.el));
            return [question.id, menu] as const;
          }
          const field = h('input', { type: question.secret ? 'password' : 'text', attrs: { required: true, maxlength: 4000, autocomplete: 'off' } });
          form.append(h('label', {}, question.label, h('span', { class: 'bb-field' }, field)));
          return [question.id, field] as const;
        });
        form.append(
          h('button', { class: 'cp-primary', type: 'submit', text: fields.length ? tr("Reply") : tr("Allow once") }),
          h('button', { class: 'cp-quiet-button', type: 'button', text: fields.length ? tr("Skip") : tr("Deny"),
            on: { click: () => void this.act(tab.id, 'decision', { id, accept: false }) } }),
        );
        form.addEventListener('submit', event => {
          event.preventDefault();
          const missing = fields.find(([, field]) => field instanceof ChoiceMenu && !field.value);
          if (missing && missing[1] instanceof ChoiceMenu) {
            missing[1].trigger.focus();
            return;
          }
          void this.act(tab.id, 'decision', { id, accept: true, answers: Object.fromEntries(fields.map(([key, field]) => [key, field.value])) });
        });
        this.el.append(form, this.time);
      }
    }
    const remaining = intervention?.expiresAt ? intervention.expiresAt - now : undefined;
    if (remaining !== undefined) {
      setText(this.time, remaining > 0 ? tr("Expires in {0}", [formatElapsed(remaining)]) : tr("Request expired"));
      if (remaining <= 0) ready = false;
    }
    setHidden(this.time, remaining === undefined);
    setHidden(this.el, !intervention);
    this.el.querySelectorAll<HTMLButtonElement>('button:not(.bb-choice__item)').forEach(button => { button.disabled = !ready; });
  }
}
