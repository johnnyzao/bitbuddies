// Connects the office's message field and dictation to a per-conversation outbox.
import { MESSAGE_MAX } from '../../../shared/messages';
import { tr } from '../../../shared/i18n';
import type { AgentInfo, Provider } from '../../../shared/types';
import {
  antigravityLimitNotice,
  canSend,
  composerMode,
  exceedsAntigravityLimit,
  isSettled,
  messageText,
  sendStatusText,
  type ComposerMode,
} from './composer-model';
import { ComposerFieldBinding, composerKey, fitComposer } from './composer-field';
import { ComposerOutbox, type ComposerReceipt, type SendMessage } from './composer-outbox';
import { ChatImages } from './chat-images';
import { ChatModelControls } from './chat-model-controls';
import type { UiContext } from './context';
import { DictationButton, DictationNotice, dictationAvailable, insertDictation, writeDictation } from './dictation';
import { composerControls, composerDictationStatus, mountComposerSurface, type ComposerVariant } from './composer-surface';
import { access } from '../net/access';
import { ProjectSkillPicker, type ProjectSkill, type SkillTrigger } from './project-skills';
import { suggestionKey } from './chat-suggestion';
import { copyText, h, setHidden, setText } from './dom';

export type { ComposerVariant } from './composer-surface';

export interface TeamComposer {
  provider: Provider;
  name: string;
  send: SendMessage;
}

export interface ComposerOptions {
  /** Esc inside the box: where the focus goes (default: only comes out of the box). */
  onEscape?: () => void;
  chooseModel?: boolean;
  pauseWhenOfficeDisconnects?: boolean;
}

export class MessageComposer {
  readonly el: HTMLElement;
  /** Box agent (or the key to the conversation in the history terminal). */
  private agentId = '';
  private team?: TeamComposer;
  private recipient?: string;
  private mode: ComposerMode = { kind: 'off', text: '' };
  private readonly delivery: ComposerOutbox;
  private readonly deliveryNotices = h('div', { hidden: true });
  private readonly lengthNotice = h('p', { class: 'ui-msg__status is-error', role: 'status', hidden: true });
  private noticeSignature = '';
  /** Box agent tool. */
  private provider: Provider = 'claude';
  private readonly fieldBinding = new ComposerFieldBinding();
  private readonly images?: ChatImages;
  private readonly modelControls?: ChatModelControls;
  private readonly imageLimits = new Map<string, { bytes: number; checked: number }>();

  private readonly surface: ReturnType<typeof mountComposerSurface>;
  private get box(): HTMLTextAreaElement { return this.surface.field; }
  private readonly dictate: DictationButton;
  private canDictate = false;
  private readonly skills?: ProjectSkillPicker;
  private skillTrigger: SkillTrigger = '$';
  private suggestion = '';
  private suggestionRevision = 0;

  constructor(
    private ctx: UiContext,
    private variant: ComposerVariant,
    private opts: ComposerOptions = {},
  ) {
    const storageKey = `bitbuddies:composer:${variant}`;
    this.delivery = new ComposerOutbox({
      clock: () => Date.now(),
      later: (delay, run) => {
        if (!ctx.signal?.aborted) setTimeout(() => { if (!ctx.signal?.aborted) run(); }, delay);
      },
      send: (agent, text, images, settings) => ctx.store.sendMessage(agent, text, images, settings, true),
      state: id => ctx.store.mock || ctx.store.connection === 'open' ? ctx.store.messageStatus(id) : Promise.resolve(undefined),
    }, agent => {
      if (agent === this.agentId) {
        this.syncButton();
        this.showDelivery();
      }
      ctx.invalidate();
    }, ctx.store.mock ? undefined : {
      read: () => sessionStorage.getItem(storageKey),
      write: snapshot => {
        if (snapshot === '[]') sessionStorage.removeItem(storageKey);
        else sessionStorage.setItem(storageKey, snapshot);
      },
    });
    const dictationStatus = composerDictationStatus();
    const notice = new DictationNotice(dictationStatus);
    this.dictate = new DictationButton(
      (result, key) => { if (key !== undefined) this.insertDictated(key, result.text); },
      (text, error) => notice.show(text, error),
      { compact: true, draftKey: () => this.agentId },
    );
    this.dictate.el.classList.add('ui-msg__mic');
    this.dictate.el.addEventListener('click', () => this.clearSuggestion(), { capture: true });
    this.dictate.el.hidden = true;
    this.surface = mountComposerSurface(variant, this.dictate.el, dictationStatus, () => { void this.send(); });
    this.el = this.surface.element;
    this.surface.row.after(this.lengthNotice, this.deliveryNotices);
    if (opts.chooseModel) {
      this.modelControls = new ChatModelControls('chat', undefined, { signal: ctx.signal });
      this.surface.submit.before(this.modelControls.el);
    }

    const field = this.surface.field;
    if (variant === 'terminal') {
      field.id = 'chat-center-message';
      this.images = new ChatImages(field, this.el, () => { this.clearSuggestion(); this.syncButton(); });
      this.surface.row.before(this.images.list);
      this.surface.submit.before(this.images.input, this.images.button);
      this.surface.row.after(this.images.notice);
      this.skills = new ProjectSkillPicker(field, id => this.loadSkills(id), (skill, mention) => {
        const end = mention.end + Number(field.value[mention.end] === ' ');
        const replacement = `${this.skillTrigger}${skill.name} `;
        if (field.value.length - (end - mention.start) + replacement.length > field.maxLength) return;
        field.setRangeText(replacement, mention.start, end, 'end');
        field.dispatchEvent(new Event('input'));
      });
      this.el.append(this.skills.el);
    }
    field.addEventListener('keydown', event => this.onKey(event));
    field.addEventListener('compositionstart', () => this.clearSuggestion());
    field.addEventListener('focus', () => this.resize());
    field.addEventListener('input', () => {
      this.clearSuggestion();
      this.delivery.edit(this.agentId, field.value);
      this.resize();
      this.syncButton();
      this.showDelivery();
      this.skills?.update();
    });
  }

  render(recipient: AgentInfo | undefined, draft = recipient?.id ?? '', team?: TeamComposer): ComposerMode['kind'] {
    this.team = team;
    this.recipient = recipient?.id;
    const { store } = this.ctx;
    this.mode = team && !store.replaying && (store.mock || access().messages) ? { kind: 'ready' } : composerMode(recipient, {
      enabled: store.mock || Boolean(store.snapshot?.meta.messages),
      local: store.mock || access().messages,
      replaying: store.replaying,
    });
    this.provider = team?.provider ?? recipient?.provider ?? 'claude';
    const available = this.mode.kind === 'ready';
    this.modelControls?.sync(recipient, available && !store.mock);

    this.showDraft(draft, available);
    this.checkDictation();
    this.surface.show(composerControls(this.variant, this.mode, team?.name ?? recipient?.name, this.provider),
      this.canDictate && (available || this.dictate.busy));
    this.skillTrigger = this.provider === 'codex' ? '$' : '/';
    this.skills?.setProject(available && !store.mock ? recipient?.id : undefined, this.skillTrigger);
    this.syncButton();
    if (available && this.images) this.checkImageInput(recipient?.id ?? draft);
    this.showDelivery();
    return this.mode.kind;
  }

  private showDraft(key: string, available: boolean): void {
    if (!this.fieldBinding.switchTo(key, available)) return;
    this.clearSuggestion();
    this.dictate.cancel();
    this.agentId = key;
    this.box.value = available ? this.delivery.draft(key) : '';
    this.box.style.removeProperty('height');
    if (available) requestAnimationFrame(() => this.resize());
  }

  private checkDictation(): void {
    void dictationAvailable().then(available => {
      if (available !== this.canDictate) {
        this.canDictate = available;
        this.ctx.invalidate();
      }
    });
  }

  focus(): void {
    if (!this.box.disabled) this.box.focus();
  }

  suggestionStamp(key: string): number | undefined {
    if (this.variant !== 'terminal' || key !== this.agentId || this.mode.kind !== 'ready' ||
        !this.ctx.prefs.chatSuggestions || this.officeOffline || this.box.value ||
        this.images?.has(key) || this.dictate.busy || this.delivery.busy(key)) return;
    return this.suggestionRevision;
  }

  showSuggestion(key: string, stamp: number, text: string): void {
    if (this.suggestionStamp(key) !== stamp || !text || text.length > 180) return;
    this.suggestion = text;
    this.surface.showSuggestion(text);
    this.ctx.announce(tr('Suggestion available. Press Tab to insert it.'));
  }

  clearSuggestion(): void {
    this.suggestionRevision++;
    if (!this.suggestion) return;
    this.suggestion = '';
    this.surface.showSuggestion('');
  }

  /** Adds context to the current draft. Only the normal composer can send it. */
  appendDraft(key: string, text: string): boolean {
    if (key !== this.agentId || this.mode.kind !== 'ready' || this.delivery.busy(key)) return false;
    const draft = [this.box.value.trimEnd(), text].filter(Boolean).join('\n\n');
    if (!canSend(draft, this.provider)) return false;
    this.box.value = draft;
    this.box.setSelectionRange(draft.length, draft.length);
    this.box.dispatchEvent(new Event('input'));
    return true;
  }

  // ---------------------------------------------------------------- internos

  private onKey(e: KeyboardEvent): void {
    if (this.skills?.keydown(e) || (e.key === 'Escape' && this.skills?.dismiss())) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (this.suggestion && this.suggestionStamp(this.agentId) !== undefined) {
      const prediction = suggestionKey(e);
      if (prediction) {
        e.preventDefault();
        e.stopPropagation();
        const text = this.suggestion;
        this.clearSuggestion();
        if (prediction === 'accept' && this.appendDraft(this.agentId, text)) {
          this.ctx.announce(tr('Suggestion inserted in the draft.'));
        }
        return;
      }
    }
    const key=composerKey(e);
    if(key.isolate)e.stopPropagation();
    if(key.action==='input')return;
    e.preventDefault();
    if(key.action==='submit')void this.send();
    else (this.opts.onEscape ?? (()=>this.box.blur()))();
  }

  /** Place a control beside the model picker, before the send button. */
  addControl(control: HTMLElement): void { this.surface.submit.before(control); }

  private async loadSkills(agent: string): Promise<ProjectSkill[]> {
    const url = `/api/messages/${encodeURIComponent(agent)}/skills`;
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error('Skills unavailable');
    return (await response.json()).skills;
  }

  /**
   * Text dictated: on the cursor, if the box is still the one of the one who dictated it; otherwise, at the end of
   * that agent's draft.
   */
  private insertDictated(key: string, text: string): void {
    if (key === this.agentId) this.clearSuggestion();
    if (key === this.agentId && !this.box.disabled) {
      const box = this.box;
      const caret = writeDictation(box, text, MESSAGE_MAX);
      this.delivery.edit(key, box.value);
      this.resize();
      this.syncButton();
      this.showDelivery();
      box.focus({ preventScroll: true });
      box.setSelectionRange(caret, caret);
    } else {
      const cur = this.delivery.draft(key);
      this.delivery.edit(key, insertDictation(cur, cur.length, cur.length, text).value.slice(0, MESSAGE_MAX));
    }
  }

  private syncButton(): void {
    const ready = this.mode.kind === 'ready';
    const sending = this.delivery.busy(this.agentId);
    const maxBytes = this.imageLimits.get(this.recipient ?? this.agentId)?.bytes ?? 0;
    this.images?.render(this.agentId, ready, ready && !sending, maxBytes);
    const hasImages = this.images?.has(this.agentId);
    const imageOnly = !this.box.value.trim() && hasImages;
    this.surface.submit.disabled = !ready || this.officeOffline || sending || !!(hasImages && !maxBytes)
      || !(canSend(this.box.value, this.provider) || imageOnly);
    const overLimit = ready && this.provider === 'antigravity' && exceedsAntigravityLimit(messageText(this.box.value));
    setText(this.lengthNotice, overLimit ? antigravityLimitNotice() : '');
    setHidden(this.lengthNotice, !overLimit);
  }

  private showDelivery(): void {
    const agent = this.agentId;
    const now = Date.now();
    const canRecover = this.mode.kind === 'ready' && !this.box.value && !this.images?.has(agent);
    const items = this.delivery.receipts(agent).filter(receipt => !receipt.dismissed).map(receipt => ({
      receipt, text: sendStatusText(receipt.status, now, receipt.provider),
    })).filter(item => item.text);
    const signature = JSON.stringify([agent, canRecover, items.map(({ receipt, text }) =>
      [receipt.status, receipt.preview, !!receipt.text, text])]);
    if (signature === this.noticeSignature) return;
    this.noticeSignature = signature;
    this.deliveryNotices.replaceChildren(...items.map(({ receipt, text }) => this.deliveryNotice(agent, receipt, text, canRecover)));
    setHidden(this.deliveryNotices, !items.length);
  }

  private deliveryNotice(agent: string, receipt: ComposerReceipt, text: string, canRecover: boolean): HTMLElement {
    const { phase } = receipt.status;
    const failed = phase === 'failed' || phase === 'rejected';
    const dismissible = isSettled(phase) || phase === 'uncertain';
    const recoverable = receipt.text && (phase === 'failed' || phase === 'uncertain');
    const recover = recoverable && h('button', {
      class: 'ui-btn', type: 'button', text: canRecover ? tr('Recover draft') : tr('Copy'),
      on: { click: () => {
        const draft = canRecover && this.delivery.recover(agent, receipt);
        if (draft) {
          this.box.value = draft;
          this.box.dispatchEvent(new Event('input'));
          this.focus();
        } else if (receipt.text) {
          void copyText(receipt.text).then(ok => this.ctx.announce(ok ? tr('Copied.') : tr("Couldn't copy.")));
        }
      } },
    });
    const dismiss = dismissible && phase !== 'delivered' && h('button', {
      class: 'ui-btn', type: 'button', text: tr('Dismiss'),
      on: { click: () => this.delivery.dismiss(agent, receipt) },
    });
    return h('div', { class: `ui-msg__status${failed ? ' is-error' : phase === 'delivered' ? ' is-ok' : ''}` },
      h('span', { role: 'status', text }), receipt.preview ? h('div', { text: receipt.preview }) : null,
      recover || null, dismiss || null);
  }

  private get officeOffline(): boolean {
    const { store } = this.ctx;
    return !!this.opts.pauseWhenOfficeDisconnects && !store.mock && store.connection !== 'open';
  }

  private checkImageInput(agent: string): void {
    const current = this.imageLimits.get(agent);
    if (current && Date.now() - current.checked < 8_000) return;
    this.imageLimits.set(agent, { bytes: current?.bytes ?? 0, checked: Date.now() });
    void this.ctx.store.chatImageLimit(agent).catch(() => 0).then(bytes => {
      this.imageLimits.set(agent, { bytes, checked: Date.now() });
      if (agent === (this.recipient ?? this.agentId)) this.syncButton();
    });
  }

  /** Grows with text up to the limit of CSS (~ 6 lines; then rolls). Hidden, measures when it appears. */
  private resize(): void {
    fitComposer(this.box);
  }

  private async send(): Promise<void> {
    const store = this.ctx.store;
    if (this.mode.kind !== 'ready' || this.officeOffline || (!store.mock && (!access().messages || store.replaying))) return;
    const agent = this.agentId;
    if (this.images?.has(agent) && !this.imageLimits.get(this.recipient ?? agent)?.bytes) return;
    const raw = this.box.value;
    if (canSend(raw, this.provider) || this.images?.has(agent)) this.clearSuggestion();
    await this.delivery.submit(agent, raw, this.provider, () => {
      if (this.agentId !== agent || this.box.value !== raw) return;
      this.box.value = '';
      this.skills?.update();
      this.resize();
    }, this.images?.submission(agent), this.modelControls?.selection(this.recipient ?? agent), this.team?.send);
  }
}
