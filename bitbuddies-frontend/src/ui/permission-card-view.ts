import { isAnswerableQuestionTool } from '../../../shared/answers';
import { tr } from '../../../shared/i18n';
import type { AgentInfo, PermissionRequestInfo } from '../../../shared/types';
import { formatClock, formatDuration } from './format';

type Request = PermissionRequestInfo;
type Requester = Pick<AgentInfo, 'kind' | 'background'>;

const destinationCopy = new Map([
  ['session', () => tr("this session only")],
  ['localSettings', () => tr("Private to your project settings")],
  ['projectSettings', () => tr("Shared through the project's versioned settings")],
  ['userSettings', () => tr("in all projects")],
  ['antigravity', () => tr("saved by Antigravity")],
]);

export function destinationLabel(destination: string): string {
  return destinationCopy.get(destination)?.() ?? destination;
}

export function expiryText(expiresAt: number, now: number, seconds = false): string {
  const left = expiresAt - now;
  const display = left <= 0 ? 'expired' : left >= 60_000 ? 'duration' : seconds ? 'seconds' : 'minute';
  switch (display) {
    case 'expired': return tr("Returning control to the terminal…");
    case 'duration': return tr("Office reply window: {0} left", [formatDuration(left)]);
    case 'seconds': return tr("Office reply window: {0} s left", [Math.ceil(left / 1000)]);
    default: return tr("Less than a minute to reply here");
  }
}

const codexNote = () => tr("Codex holds the approval while this card is active. When you respond or the timer ends, check the terminal.");
export const CODEX_PERMISSION_NOTE = codexNote();

export interface PermissionOptions {
  always: boolean;
  interrupt: boolean;
  reasonRequired: boolean;
  seconds: boolean;
  /** Whether the request can be handed back to a terminal. Antigravity sessions over ACP have none. */
  terminal: boolean;
  note: string;
}

/** Describe the provider's controls without granting authority to read or submit. */
export function permissionOptions(request: Pick<Request, 'provider' | 'suggestions'> & Partial<Pick<Request, 'tool' | 'questions'>>, requester: Requester): PermissionOptions {
  const codex = request.provider === 'codex';
  const antigravity = request.provider === 'antigravity';
  let note = '';
  if (codex) note = codexNote();
  else if (antigravity && isQuestionRequest(request)) note = tr("Antigravity waits for your answer here before it continues.");
  else if (antigravity) note = tr("Antigravity waits for this decision in the background. With no reply in time, the request is denied.");
  else if (requester.kind === 'sub' && requester.background) {
    note = tr("This request is from a background subagent. Reply in this card or choose Answer in terminal to send it there.");
  }
  return {
    always: !codex && Boolean(request.suggestions?.length),
    interrupt: !codex && !antigravity,
    reasonRequired: codex,
    seconds: codex || antigravity,
    terminal: !antigravity,
    note,
  };
}

export function isQuestionRequest(ticket: Partial<Pick<Request, 'tool' | 'questions' | 'provider'>> | undefined): boolean {
  return isAnswerableQuestionTool(ticket?.tool, ticket?.provider) && (ticket?.questions?.length ?? 0) > 0;
}

export function permissionCardView(ticket: Request, requester: Requester, now: number, drafting: boolean) {
  const codex = ticket.provider === 'codex';
  const question = isQuestionRequest(ticket);
  const options = permissionOptions(ticket, requester);
  const source = ticket.subagent ? tr(" · subagent {0}", [ticket.subagent]) : '';
  const times = [formatClock(ticket.createdAt), formatClock(ticket.expiresAt)];
  const remaining = ticket.expiresAt - now;
  const presentation = question ? {
    title: (ticket.questions?.length ?? 0) > 1 ? tr("Questions for you") : tr("Question for you"),
    label: tr("Agent's question"),
    description: options.terminal ? tr("Only the first reply counts, here or in the terminal{0}.", [source])
      : tr('Answer this question in the office.'),
  } : {
    title: tr("Asks for permission"),
    label: tr("Permission request"),
    description: ticket.icon + ' ' + ticket.text + source,
  };
  return {
    ...presentation, question, codex, options,
    mode: question ? 'ask' : 'perm',
    timer: !options.terminal && remaining <= 0 ? tr('Request expired') : expiryText(ticket.expiresAt, now, options.seconds),
    timerCompact: question && remaining > 0 ? formatDuration(Math.max(1000, remaining)) : undefined,
    timerTitle: !options.terminal ? tr('Reply in the office before {0}.', [times[1]]) : codex
      ? tr("Opened at {0}. At {1}, if no office decision was received, answer in the Codex terminal.", times)
      : tr("Opened at {0}. The office can accept your reply until {1}, then the terminal takes over.", times),
    denialHelp: question ? tr("Skip this question. The agent can continue and will see any reason you add.")
      : codex ? tr("Codex needs a reason before it can deny this action.") : '',
    terminalHelp: codex ? tr("Send the request back to Codex now and decide in its terminal.")
      : tr("Close the office card and answer the request in your terminal."),
    queue: ticket.queued ? tr("+{0} {1} waiting behind this one", [ticket.queued, ticket.queued === 1 ? tr("request") : tr("requests")]) : '',
    suggestions: options.always ? ticket.suggestions ?? [] : [],
    showSuggestions: !question && options.always && !drafting,
    reasonHint: options.reasonRequired
      ? tr("Tell Codex why you are declining. For example, ask it to use the project's package manager.")
      : tr("You can leave a note for the agent, such as “{0}”.", [question ? tr("choose the option that leaves files untouched") : tr("use the package manager already configured in this project")]),
    reasonLabel: options.reasonRequired ? tr("Reason for denying (required)") : tr("Reason for denying (optional)"),
  };
}
