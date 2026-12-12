import { tr } from '../../../shared/i18n';
import { MESSAGE_MAX, messageError } from '../../../shared/messages';
import type { AgentInfo, OutboxStatus, Provider } from '../../../shared/types';

export { enterSends } from './composer-field';

const claudeConnectionHint = (recipient: AgentInfo | undefined) => recipient?.claudeJobId
  ? tr("This Claude session hasn't connected to BitBuddies. If the messages plugin is installed, restart the background session after its current turn.")
  : tr("This Claude session hasn't connected to BitBuddies. Reload the messages plugin or reopen the session. If the plugin is missing, install bitbuddies-messages@bitbuddies in Claude Code.");
export const ANTIGRAVITY_HINT = tr("This Antigravity session hasn't connected to BitBuddies yet. Restart Antigravity CLI so it loads the BitBuddies hook, then send a prompt there.");
export const CODEX_BRIDGE_HINT = tr("For Codex delivery from Docker, connect the host bridge. Run npm run codex:bridge in the BitBuddies folder if it is not already connected.");

type Channel = 'codex' | 'claude' | 'antigravity';
function composerChannel(provider?: Provider): Channel {
  return provider === 'codex' || provider === 'antigravity' ? provider : 'claude';
}

const guidance = {
  claude: {
    elsewhere: () => tr("Continue this conversation in Claude Code."),
    setup: claudeConnectionHint,
    usage: () => tr("Send this text to the open Claude session. Press Enter to send or Shift+Enter for another line."),
  },
  codex: {
    elsewhere: () => tr("Continue this conversation in Codex."),
    setup: () => CODEX_BRIDGE_HINT,
    usage: () => tr("Codex takes the next prompt from its session queue when ready. Press Enter to send or Shift+Enter for another line."),
  },
  antigravity: {
    elsewhere: () => tr("Continue this conversation in Antigravity."),
    setup: () => ANTIGRAVITY_HINT,
    usage: () => tr("Antigravity reads the message during its current turn, or at the start of the next one if it is idle. Press Enter to send or Shift+Enter for another line."),
  },
} satisfies Record<Channel, { elsewhere: () => string; setup: (recipient: AgentInfo | undefined) => string; usage: () => string }>;

export type ComposerMode =
  | { kind: 'ready' }
  | { kind: 'hint'; text: string }
  | { kind: 'off'; text: string };
export interface ComposerEnv {
  enabled: boolean;
  local: boolean;
  replaying: boolean;
}

type Admission = 'replay' | 'subagent' | 'ended' | 'disabled' | 'remote';
type Applicant = { recipient: AgentInfo | undefined; environment: ComposerEnv };

// Keep the first reason visible when multiple limits overlap.
const restrictions: readonly [reason: Admission, applies: (applicant: Applicant) => boolean][] = [
  ['replay', ({ environment }) => environment.replaying],
  ['subagent', ({ recipient }) => recipient?.kind === 'sub'],
  ['ended', ({ recipient }) => !recipient || ['offline', 'done'].includes(recipient.status)],
  ['disabled', ({ environment }) => !environment.enabled],
  ['remote', ({ environment }) => !environment.local],
];
const explanations = {
  replay: () => tr("Switch back to the live office to send a message."),
  subagent: () => tr("Address your message to the main session instead of the subagent."),
  ended: () => tr("Session ended"),
  disabled: (channel: Channel) => guidance[channel].elsewhere(),
  remote: () => tr("Open BitBuddies at http://localhost or 127.0.0.1 on the office computer to send a message."),
} satisfies Record<Admission, (channel: Channel) => string>;

export function composerMode(recipient: AgentInfo | undefined, environment: ComposerEnv): ComposerMode {
  const channel = composerChannel(recipient?.provider);
  const applicant = { recipient, environment };
  const restriction = restrictions.find(([, applies]) => applies(applicant));
  if (restriction) return { kind: 'off', text: explanations[restriction[0]](channel) };
  return recipient?.canMessage ? { kind: 'ready' } : { kind: 'hint', text: guidance[channel].setup(recipient) };
}

export function composerTip(provider?: Provider): string {
  return guidance[composerChannel(provider)].usage();
}

export function messageText(raw: string): string {
  return raw.trimEnd();
}

export const ANTIGRAVITY_PROMPT_MAX_BYTES = 20_000;

export function exceedsAntigravityLimit(text: string): boolean {
  return new TextEncoder().encode(text).length > ANTIGRAVITY_PROMPT_MAX_BYTES;
}

export function antigravityLimitNotice(): string {
  return tr('Antigravity messages can contain up to {0} bytes.', [ANTIGRAVITY_PROMPT_MAX_BYTES]);
}

export function canSend(raw: string, provider?: Provider): boolean {
  const length = messageText(raw).length;
  return length > 0 && length <= MESSAGE_MAX
    && (provider !== 'antigravity' || !exceedsAntigravityLimit(messageText(raw)));
}

export type SendPhase = 'sending' | 'rejected' | OutboxStatus;

export interface SendState {
  phase: SendPhase;
  id?: string;
  error?: string;
  at: number;
}

export const DELIVERED_SHOW_MS = 12_000;

type ReceiptUsage = { channel: Channel; error: string | undefined };
type ReceiptPresentation = { text: (details: ReceiptUsage) => string; final?: true; visibleFor?: number };
const messages: Record<SendPhase, ReceiptPresentation> = {
  sending: { text: () => tr("Sending…") },
  queued: {
    text: ({ channel }) => channel === 'claude'
      ? tr("In the queue until the session picks it up…")
      : channel === 'antigravity' ? tr("In the queue. Antigravity reads it during its turn, or when you next prompt it in the terminal…")
      : tr("Accepted by the queue. Waiting for the Codex bridge…"),
  },
  sent: {
    text: ({ channel }) => channel === 'claude'
      ? tr("Claude has the queued message. Waiting for confirmation…")
      : channel === 'antigravity' ? tr("Antigravity is taking the message…")
      : tr("The bridge is passing the message to the session…"),
  },
  uncertain: { text: () => tr('Delivery unconfirmed. Check the conversation before sending again.') },
  delivered: {
    final: true,
    visibleFor: DELIVERED_SHOW_MS,
    text: ({ channel }) => channel === 'claude'
      ? tr("Delivered ✓ The session may still be finishing a turn.")
      : channel === 'antigravity' ? tr("Delivered ✓ Antigravity has the message.")
      : tr("Delivered ✓ Codex will read it from the session queue when ready."),
  },
  failed: { final: true, text: ({ error }) => tr("Not delivered: {0}", [error ?? tr("unknown error")]) },
  rejected: { final: true, text: ({ error }) => tr("Couldn't send: {0}", [error ?? tr("unknown error")]) },
};

function presentation(phase: SendPhase): ReceiptPresentation | undefined {
  return Object.hasOwn(messages, phase) ? messages[phase] : undefined;
}

export function isSettled(phase: SendPhase): boolean {
  return presentation(phase)?.final === true;
}

export function sendStatusText(status: SendState | undefined, now: number, provider?: Provider): string {
  if (!status) return '';
  const view = presentation(status.phase);
  if (!view || (view.visibleFor !== undefined && now - status.at >= view.visibleFor)) return '';
  return view.text({ channel: composerChannel(provider), error: status.error && messageError(status.error) });
}

// Keep checking an uncertain receipt at a slower cadence.
export const POLL_LIMIT_MS = 120_000;
const receiptSchedule = [[10_000, 700], [40_000, 1_500]] as const;
export function pollDelay(elapsed: number): number {
  return receiptSchedule.find(([until]) => elapsed < until)?.[1] ?? (elapsed < POLL_LIMIT_MS ? 3_000 : 15_000);
}

export const LOST_ERROR = tr("This message is no longer in the BitBuddies delivery log.");
export const TIMEOUT_ERROR = tr("no confirmation arrived. Check the Claude Code terminal");
export const CODEX_TIMEOUT_ERROR = tr("no confirmation arrived. Check Codex");
export const OFFLINE_ERROR = tr("couldn't reach BitBuddies");

export const ANTIGRAVITY_TIMEOUT_ERROR = tr("no confirmation arrived. Check the Antigravity session in the office terminal");

export function timeoutError(provider?: Provider): string {
  const channel = composerChannel(provider);
  return channel === 'claude' ? TIMEOUT_ERROR : channel === 'antigravity' ? ANTIGRAVITY_TIMEOUT_ERROR : CODEX_TIMEOUT_ERROR;
}
