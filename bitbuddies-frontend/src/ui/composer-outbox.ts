import type { OutboxMessage, Provider } from '../../../shared/types';
import type { MessageImage, MessageSettings } from '../../../shared/messages';
import { canSend, isSettled, LOST_ERROR, messageText, OFFLINE_ERROR, POLL_LIMIT_MS, pollDelay, timeoutError, type SendState } from './composer-model';

type Channel = {
  clock: () => number;
  later: (delay: number, step: () => void) => void;
  send: (agent: string, text: string, images?: MessageImage[], settings?: MessageSettings) => Promise<{ message: OutboxMessage } | { error: string }>;
  state: (id: string) => Promise<OutboxMessage | null | undefined>;
};
type AgentOutbox = {
  draft?: string;
  status?: SendState;
  provider?: Provider;
  dispatch?: object;
  finishImages?: () => void;
};

/** Match drafts and delivery receipts to agent sessions, even when the visible composer changes. */
export class ComposerOutbox {
  private readonly agents = new Map<string, AgentOutbox>();

  constructor(private readonly io: Channel, private readonly refresh: (agent: string) => void) {}

  draft(agent: string): string { return this.agents.get(agent)?.draft ?? ''; }
  edit(agent: string, draft: string): void { this.slot(agent).draft = draft; }
  busy(agent: string): boolean {
    const saved = this.agents.get(agent);
    return saved?.status?.phase === 'sending' || !!saved?.finishImages;
  }
  receipt(agent: string) {
    const saved = this.agents.get(agent);
    return { status: saved?.status, provider: saved?.provider };
  }

  async submit(agent: string, raw: string, provider: Provider, clearView: () => void,
    images?: { encode: () => Promise<MessageImage[]>; clear: () => void; error: string }, settings?: MessageSettings): Promise<void> {
    if (!canSend(raw) && !(images && !raw.trim())) return;
    const saved = this.slot(agent);
    if (this.busy(agent)) return;
    const dispatch = {};
    saved.dispatch = dispatch;
    saved.provider = provider;
    this.note(agent, saved, { phase: 'sending', at: this.io.clock() });
    const attachments = images && await images.encode().catch(() => undefined);
    if (images && !attachments) {
      this.note(agent, saved, { phase: 'rejected', error: images.error, at: this.io.clock() });
      return;
    }
    let response: Awaited<ReturnType<Channel['send']>>;
    try {
      const text = messageText(raw);
      response = settings ? await this.io.send(agent, text, attachments, settings)
        : attachments ? await this.io.send(agent, text, attachments) : await this.io.send(agent, text);
    }
    catch { response = { error: OFFLINE_ERROR }; }
    if (saved.dispatch !== dispatch) return;
    if ('error' in response) {
      this.note(agent, saved, { phase: 'rejected', error: response.error, at: this.io.clock() });
      return;
    }

    const removeDraft = () => {
      images?.clear();
      if ((saved.draft ?? '') === raw) {
        delete saved.draft;
        clearView();
      }
    };
    const receipt = response.message;
    if (!images || receipt.status === 'delivered') removeDraft();
    else if (!isSettled(receipt.status)) saved.finishImages = removeDraft;
    this.note(agent, saved, { phase: receipt.status, id: receipt.id, error: receipt.error, at: this.io.clock() });
    if (!isSettled(receipt.status)) this.follow(agent, saved, dispatch, receipt.id, this.io.clock());
  }

  private slot(agent: string): AgentOutbox {
    let account = this.agents.get(agent);
    if (!account) {
      account = {};
      this.agents.set(agent, account);
    }
    return account;
  }

  private note(agent: string, outbox: AgentOutbox, detail: SendState): void {
    if (isSettled(detail.phase)) {
      if (detail.phase === 'delivered') outbox.finishImages?.();
      outbox.finishImages = undefined;
    }
    outbox.status = detail;
    this.refresh(agent);
  }

  private follow(agent: string, outbox: AgentOutbox, dispatch: object, id: string, started: number): void {
    let received = started;
    const current = () => outbox.dispatch === dispatch && outbox.status?.id === id;
    const inquire = async () => {
      if (!current()) return;
      let state: OutboxMessage | null | undefined;
      try { state = await this.io.state(id); }
      catch { /* Transient network failure. */ }
      if (!current()) return;
      const at = this.io.clock();
      if (state === null) {
        this.note(agent, outbox, { phase: 'failed', id, error: LOST_ERROR, at });
        return;
      }
      if (state) {
        received = at;
        if (state.status !== outbox.status?.phase || state.error !== outbox.status?.error) {
          this.note(agent, outbox, { phase: state.status, id, error: state.error, at });
        }
        if (isSettled(state.status)) return;
      }
      if (at - received >= POLL_LIMIT_MS) {
        this.note(agent, outbox, { phase: 'failed', id, error: timeoutError(outbox.provider), at });
        return;
      }
      this.io.later(pollDelay(at - started), () => void inquire());
    };
    this.io.later(pollDelay(0), () => void inquire());
  }
}
