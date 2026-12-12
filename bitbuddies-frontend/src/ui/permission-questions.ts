import { ANSWER_OTHER_MAX, checkAnswers, validOtherLength } from '../../../shared/answers';
import { tr } from '../../../shared/i18n';
import type { AskQuestion, PermissionAnswer } from '../../../shared/types';
import { h } from './dom';

export type AskChoice = {
  options: readonly number[];
  otherOn: boolean;
  otherText: string;
};

export function answerFor(question: AskQuestion, selection: AskChoice | undefined): PermissionAnswer | undefined {
  if (!selection) return;
  const known = new Set(question.options.map(({ index }) => index));
  const typed = selection.otherOn ? selection.otherText.trim() : undefined;
  if (typed !== undefined && (!typed || !validOtherLength(typed))) return;
  const choiceIndex = typed && !question.multiSelect ? [] : selection.options.filter(index => known.has(index));
  if (!typed && !choiceIndex.length) return;
  const answer: PermissionAnswer = { question: question.index };
  if (typed !== undefined) answer.other = typed;
  if (choiceIndex.length) answer.options = choiceIndex;
  return answer;
}

export function buildAnswers(questions: readonly AskQuestion[], choices: ReadonlyMap<number, AskChoice>): PermissionAnswer[] | undefined {
  const candidate = questions.map(question => answerFor(question, choices.get(question.index)));
  if (candidate.every(answer => answer !== undefined)) return checkAnswers(questions, candidate);
}

export function questionOverview(questions: readonly AskQuestion[]): DocumentFragment {
  const contents = document.createDocumentFragment();
  for (const q of questions) {
    const options = h('ol', { class: 'ui-ask__opts' });
    for (const option of q.options) {
      options.append(h('li', {}, h('strong', { text: option.label }),
        option.description ? h('span', { class: 'ui-ask__desc', text: option.description }) : null));
    }
    contents.append(h('div', { class: 'ui-ask__q' },
      q.header ? h('span', { class: 'ui-ask__tag', text: q.header }) : null,
      h('p', { class: 'ui-ask__question', text: q.question }),
      q.multiSelect ? h('p', { class: 'ui-ask__hint', text: tr("You can pick more than one") }) : null,
      options));
  }
  return contents;
}

type QuestionControl = {
  question: AskQuestion;
  node: HTMLElement;
  selection: () => AskChoice;
  disable: (blocked: boolean) => void;
};

export class PermissionQuestions {
  readonly el: HTMLFormElement;
  private controls: QuestionControl[] = [];
  private presented?: string;

  constructor(private readonly edited: () => void, private readonly reply: () => void) {
    this.el = h('form', {
      class: 'ui-perm-ask',
      hidden: true,
      attrs: { 'aria-label': tr("Agent's questions") },
      on: {
        submit: event => { event.preventDefault(); this.reply(); },
        change: edited,
      },
    });
  }

  clear(): void {
    this.controls = [];
    this.presented = undefined;
    this.el.replaceChildren();
  }

  show(request: string, questions: readonly AskQuestion[]): void {
    if (request === this.presented) return;
    this.presented = request;
    const body = document.createDocumentFragment();
    this.controls = questions.map(question => {
      const control = this.makeQuestion(request, question);
      body.append(control.node);
      return control;
    });
    this.el.replaceChildren(body);
  }

  disable(blocked: boolean): void {
    for (const control of this.controls) control.disable(blocked);
  }

  answers(): PermissionAnswer[] | undefined {
    const current = new Map<number, AskChoice>();
    for (const entry of this.controls) current.set(entry.question.index, entry.selection());
    return buildAnswers(this.controls.map(({ question }) => question), current);
  }

  private makeQuestion(request: string, question: AskQuestion): QuestionControl {
    const { header, index, options, multiSelect } = question;
    const name = 'ask-' + request + '-' + index;
    const buttonType = multiSelect ? 'checkbox' : 'radio';
    const rows = new Map<HTMLInputElement, number>();
    const newChoice = (value: string, label: string, description?: string) => {
      const button = h('input', { class: 'ui-perm-ask__input', type: buttonType, attrs: { name, value } });
      const title = h('span', { class: 'ui-perm-ask__opt-text' },
        h('strong', { text: label }), description ? h('span', { class: 'ui-ask__desc', text: description }) : null);
      return { button, label: h('label', { class: 'ui-perm-ask__opt' }, button, title) };
    };
    const intro = h('legend', { class: 'ui-perm-ask__legend' },
      header ? h('span', { class: 'ui-ask__tag', text: header }) : null,
      h('span', { class: 'ui-ask__question', text: question.question }));
    const hint = h('p', { class: 'ui-ask__hint', text: multiSelect ? tr("You can pick more than one") : tr("Pick one") });
    const node = h('fieldset', { class: 'ui-perm-ask__q' }, intro, hint);
    for (const option of options) {
      const choice = newChoice(String(option.index), option.label, option.description);
      rows.set(choice.button, option.index);
      node.append(choice.label);
    }
    const alternative = newChoice('other', tr("Other"));
    const warning = h('p', { class: 'ui-perm__status is-error', hidden: true, role: 'alert',
      text: tr('Shorten your answer to {0} characters. Your draft is still here.', [ANSWER_OTHER_MAX]) });
    const text = h('input', {
      class: 'ui-perm-ask__text', type: 'text',
      attrs: { placeholder: tr("Write your answer"), autocomplete: 'off', 'aria-label': tr("Other answer for: {0}", [question.question]) },
      on: {
        input: () => {
          if (text.value.trim()) alternative.button.checked = true;
          const invalid = !validOtherLength(text.value);
          warning.hidden = !invalid;
          text.setAttribute('aria-invalid', String(invalid));
          this.edited();
        },
        keydown: event => {
          switch (event.key) {
            case 'Enter': event.preventDefault(); this.reply(); break;
            case 'Escape': event.preventDefault(); text.blur(); break;
          }
        },
      },
    });
    node.addEventListener('change', () => {
      warning.hidden = !alternative.button.checked || validOtherLength(text.value);
      text.setAttribute('aria-invalid', String(!warning.hidden));
    });
    node.append(h('div', { class: 'ui-perm-ask__other' }, alternative.label, h('span', { class: 'bb-field ui-perm-ask__field' }, text)), warning);
    return {
      question, node,
      selection: () => {
        const options: number[] = [];
        for (const [box, key] of rows) if (box.checked) options.push(key);
        return { options, otherOn: alternative.button.checked, otherText: text.value };
      },
      disable: blocked => {
        for (const box of rows.keys()) box.disabled = blocked;
        alternative.button.disabled = text.disabled = blocked;
      },
    };
  }
}
