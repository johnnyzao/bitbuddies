import type { OutboxMessage, Provider } from '../../../shared/types';
import type { MessageImage, MessageSettings } from '../../../shared/messages';
import { canSend, DELIVERED_SHOW_MS, isSettled, messageText, POLL_LIMIT_MS, pollDelay, type SendState } from './composer-model';

export type SendMessage = (agent: string, text: string, images?: MessageImage[], settings?: MessageSettings) => Promise<{ message: OutboxMessage } | { error: string }>;

type Channel = {
  clock: () => number;
  later: (delay: number, step: () => void) => void;
  send: SendMessage;
  state: (id: string) => Promise<OutboxMessage | null | undefined>;
};

export type ComposerReceipt = {
  status: SendState;
  provider: Provider;
  text?: string;
  preview?: string;
  dismissed?: boolean;
};
type AgentOutbox = {
  draft: string;
  revision: number;
  receipts: ComposerReceipt[];
  attachment?: { receipt: ComposerReceipt; finish: () => void };
};
type SessionStore = { read: () => string | null; write: (snapshot: string) => void };

/** Keep each accepted message independent of new edits and subsequent messages. */
export class ComposerOutbox {
  private readonly agents = new Map<string, AgentOutbox>();

  constructor(private readonly io: Channel, private readonly refresh: (agent: string) => void, private readonly session?: SessionStore) {
    this.restore();
  }

  draft(agent: string): string { return this.agents.get(agent)?.draft ?? ''; }
  edit(agent: string, draft: string): void {
    const saved = this.slot(agent);
    saved.draft = draft;
    saved.revision++;
    this.save();
  }
  busy(agent: string): boolean {
    const saved = this.agents.get(agent);
    return !!saved?.attachment || saved?.receipts.some(receipt => receipt.status.phase === 'sending') === true;
  }
  receipts(agent: string): readonly ComposerReceipt[] {
    return this.agents.get(agent)?.receipts ?? [];
  }
  recover(agent: string, receipt: ComposerReceipt): string | undefined {
    if (!receipt.text || this.draft(agent) || !this.receipts(agent).includes(receipt)
      || (receipt.status.phase !== 'failed' && receipt.status.phase !== 'uncertain')) return undefined;
    this.edit(agent, receipt.text);
    return receipt.text;
  }
  dismiss(agent: string, receipt: ComposerReceipt): void {
    if (!isSettled(receipt.status.phase) && receipt.status.phase !== 'uncertain') return;
    const saved = this.slot(agent);
    if (receipt.status.phase === 'uncertain' && receipt.status.id) {
      receipt.dismissed = true;
      if (saved.attachment?.receipt === receipt) delete saved.attachment;
    } else {
      saved.receipts = saved.receipts.filter(item => item !== receipt);
    }
    this.save();
    this.refresh(agent);
  }

  async submit(agent: string, raw: string, provider: Provider, clearView: () => void,
    images?: { encode: () => Promise<MessageImage[]>; clear: () => void; error: string }, settings?: MessageSettings,
    send: SendMessage = this.io.send): Promise<void> {
    if ((!canSend(raw, provider) && !(images && !raw.trim())) || this.busy(agent)) return;
    const saved = this.slot(agent);
    const revision = saved.revision;
    const receipt: ComposerReceipt = {
      status: { phase: 'sending', at: this.io.clock() }, provider, text: raw || undefined,
      preview: raw.trim().slice(0, 64),
    };
    saved.receipts = saved.receipts.filter(item => item.status.phase !== 'rejected');
    saved.receipts.push(receipt);
    this.note(agent, saved, receipt, receipt.status);

    const attachments = images && await images.encode().catch(() => undefined);
    if (images && !attachments) {
      this.note(agent, saved, receipt, { phase: 'rejected', error: images.error, at: this.io.clock() });
      return;
    }
    let response: Awaited<ReturnType<Channel['send']>>;
    try {
      const text = messageText(raw);
      response = settings ? await send(agent, text, attachments, settings)
        : attachments ? await send(agent, text, attachments) : await send(agent, text);
    } catch {
      this.note(agent, saved, receipt, { phase: 'uncertain', at: this.io.clock() });
      return;
    }
    if ('error' in response) {
      this.note(agent, saved, receipt, { phase: 'rejected', error: response.error, at: this.io.clock() });
      return;
    }

    const removeDraft = () => {
      images?.clear();
      if (saved.revision === revision) {
        saved.draft = '';
        saved.revision++;
        clearView();
      }
    };
    const { id, status, error } = response.message;
    if (!images && status !== 'failed') removeDraft();
    if (images) saved.attachment = { receipt, finish: removeDraft };
    this.note(agent, saved, receipt, { phase: status, id, error, at: this.io.clock() });
    if (!isSettled(status)) this.follow(agent, saved, receipt, id);
  }

  private slot(agent: string): AgentOutbox {
    let saved = this.agents.get(agent);
    if (!saved) {
      saved = { draft: '', revision: 0, receipts: [] };
      this.agents.set(agent, saved);
    }
    return saved;
  }

  private note(agent: string, outbox: AgentOutbox, receipt: ComposerReceipt, status: SendState): void {
    receipt.status = status;
    if (status.phase === 'delivered' || status.phase === 'rejected') delete receipt.text;
    if (isSettled(status.phase)) delete receipt.dismissed;
    if (isSettled(status.phase) && outbox.attachment?.receipt === receipt) {
      const attachment = outbox.attachment;
      delete outbox.attachment;
      if (status.phase === 'delivered') attachment.finish();
    }
    this.save();
    this.refresh(agent);
  }

  private follow(agent: string, outbox: AgentOutbox, receipt: ComposerReceipt, id: string): void {
    const started = receipt.status.at;
    let received = this.io.clock();
    const inquire = async () => {
      let state: OutboxMessage | null | undefined;
      try { state = await this.io.state(id); }
      catch { /* Transient network failure. */ }
      const at = this.io.clock();
      if (state === null && receipt.dismissed) {
        // After a restart or retention expiry this identifier cannot be reconciled.
        outbox.receipts = outbox.receipts.filter(item => item !== receipt);
        this.save();
        return;
      }
      if (state) received = at;
      const phase = state?.status ?? (state === null || at - received >= POLL_LIMIT_MS ? 'uncertain' : receipt.status.phase);
      const error = state?.error;
      if (phase !== receipt.status.phase || (state && error !== receipt.status.error)) {
        this.note(agent, outbox, receipt, { phase, id, error, at });
      }
      if (!isSettled(phase)) this.io.later(pollDelay(at - started), () => void inquire());
    };
    this.io.later(pollDelay(this.io.clock() - started), () => void inquire());
  }

  private save(): void {
    for (const saved of this.agents.values()) {
      saved.receipts = saved.receipts.filter(receipt => receipt.status.phase !== 'delivered'
        || this.io.clock() - receipt.status.at < DELIVERED_SHOW_MS);
    }
    if (!this.session) return;
    const snapshot = [...this.agents].map(([agent, { draft, receipts }]) => [agent, {
      draft,
      receipts: receipts.filter(receipt => receipt.status.phase !== 'delivered' && receipt.status.phase !== 'rejected')
        .map(({ status, provider, text, dismissed }) => ({
          status: status.phase === 'sending' ? { ...status, phase: 'uncertain' } : status, provider, text, dismissed,
        })),
    }] as const).filter(([, saved]) => saved.draft || saved.receipts.length);
    try { this.session.write(JSON.stringify(snapshot)); } catch { /* Session storage may be unavailable. */ }
  }

  private restore(): void {
    if (!this.session) return;
    try {
      const snapshot: [string, Pick<AgentOutbox, 'draft' | 'receipts'>][] = JSON.parse(this.session.read() ?? '[]');
      for (const [agent, { draft, receipts }] of snapshot) {
        const saved = { draft, receipts, revision: 0 };
        this.agents.set(agent, saved);
        for (const receipt of receipts) {
          receipt.preview = receipt.text?.trim().slice(0, 64);
          const { id, phase } = receipt.status;
          if (id && !isSettled(phase)) this.follow(agent, saved, receipt, id);
        }
      }
    } catch { /* Ignore an unreadable snapshot. */ }
  }
}
