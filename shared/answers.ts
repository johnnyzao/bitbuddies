import { truncate } from './activity-caption';
import { maskSecrets } from './activity-redaction';
import { tr } from './i18n';
import type { AskQuestion, PermissionAnswer } from './types';

export const ANSWER_OTHER_MAX = 1_000;

// Match Rust str::chars() rather than the UTF-16 length of an HTML input.
export function validOtherLength(text: string): boolean {
  let total = 0;
  for (const _ of text.trim()) if (++total > ANSWER_OTHER_MAX) return false;
  return true;
}
export const ASK_TOOL = 'AskUserQuestion';
/** Antigravity's question tool, from a terminal hook or an ACP form. */
export const ANTIGRAVITY_ASK_TOOL = 'ask_question';

/** Questions BitBuddies can answer on the agent's behalf. Codex questions are only shown. */
export function isAnswerableQuestionTool(tool: string | undefined, provider: string | undefined): boolean {
  return tool === ASK_TOOL ? provider !== 'codex' : tool === ANTIGRAVITY_ASK_TOOL && provider === 'antigravity';
}

type Choice = { allowed: Set<number>; many: boolean; accepted?: PermissionAnswer };

function rubric(questions: readonly AskQuestion[]): Map<number, Choice> {
  const criteria = new Map<number, Choice>();
  for (const { index, multiSelect, options } of questions) {
    criteria.set(index, { allowed: new Set(options.map(option => option.index)), many: Boolean(multiSelect) });
  }
  return criteria;
}

export function checkAnswers(questions: readonly AskQuestion[], answers: readonly PermissionAnswer[] | undefined): PermissionAnswer[] | undefined {
  if (!Array.isArray(answers) || answers.length !== questions.length || !answers.length) return undefined;
  const criteria = rubric(questions);
  if (criteria.size !== questions.length) return undefined;

  for (const response of answers) {
    const choice = criteria.get(response?.question);
    if (!choice || choice.accepted) return undefined;
    const picked = new Set<number>();
    for (const index of Array.isArray(response.options) ? response.options : []) {
      if (!choice.allowed.has(index) || picked.has(index)) return undefined;
      picked.add(index);
    }
    const note = typeof response.other === 'string' ? response.other.trim() : '';
    const selections = picked.size + Number(note.length > 0);
    if (!validOtherLength(note) || selections === 0 || !choice.many && selections !== 1) return undefined;
    choice.accepted = {
      question: response.question,
      ...(picked.size && { options: Array.from(picked).sort((a, b) => a - b) }),
      ...(note && { other: note }),
    };
  }
  return Array.from(criteria.values(), row => row.accepted!);
}

export function answerSummary(questions: readonly AskQuestion[], answers: readonly PermissionAnswer[]): string {
  const labels = new Map(questions.map(({ index, header, question, options }) => [index, {
    heading: header ?? truncate(question, 40), choices: new Map(options.map(option => [option.index, option.label])),
  }]));
  const lines: string[] = [];
  for (const response of answers) {
    const question = labels.get(response.question);
    if (!question) continue;
    const selections: string[] = [];
    for (const key of response.options ?? []) selections.push(question.choices.get(key) ?? tr("option {0}", [key + 1]));
    if (response.other) selections.push('“' + truncate(maskSecrets(response.other), 80) + '”');
    lines.push(question.heading + ': ' + selections.join(', '));
  }
  return truncate(lines.join(' · '), 300);
}
