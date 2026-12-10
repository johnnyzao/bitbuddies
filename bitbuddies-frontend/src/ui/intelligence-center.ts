import { tr } from '../../../shared/i18n';
import type { AgentInfo, OutboxMessage, TerminalEntry } from '../../../shared/types';
import type { Rect } from '../art/api';
import { access } from '../net/access';
import { TranscriptStream } from '../net/transcript-stream';
import type { OfficeSurfaceWorld } from '../world';
import { createAvatarPlaceholder, updateAvatar } from './avatar';
import { attachScrollbar, attachSegmentedMotion, ChoiceMenu } from './component-motion';
import { canSend, isSettled, pollDelay, POLL_LIMIT_MS, sendStatusText, timeoutError } from './composer-model';
import type { UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setStyleVar, setText } from './dom';
import { formatClock } from './format';
import {
  buildDispatchPrompt,
  buildSynthesisPrompt,
  collectParticipants,
  extractLatestAssistantReply,
  INTELLIGENCE_MODES,
  modeDescription,
  modeLabel,
  type AgentReplySnapshot,
  type DispatchReceipt,
  type IntelligenceMode,
  type IntelligenceParticipant,
  type IntelligenceThreadItem,
} from './intelligence-center-model';
import { ICONS } from './icons';
import { statusLabel } from './model';
import { INTELLIGENCE_CENTER_ICON, INTELLIGENCE_CENTER_TITLE_ICON } from './office-menu-art';
import { mountOfficeSurface } from './office-surface-launch';
import { PermissionCard, permissionAgents } from './permission';
import { PopupShell, type PopupOrigin } from './popup-shell';
import { terminalUrl } from './terminal';
import { createProviderTag, createStatusDot, updateProviderTag, updateStatusDot } from './widgets';
import './intelligence-center.css';

type MobileTab = 'team' | 'thread' | 'synth';

export class IntelligenceCenter {
  readonly button: HTMLButtonElement;
  readonly el: HTMLDialogElement;
  private readonly shell: PopupShell;

  private readonly subtitle = h('p', { class: 'ic-title-sub' });
  private readonly teamCount = h('span', { class: 'ic-count', text: '0' });
  private readonly teamList = h('div', { class: 'ic-team-list' });
  private readonly threadList = h('ol', { class: 'ic-thread', attrs: { 'aria-live': 'polite' } });
  private readonly threadEmpty = h('p', {
    class: 'ic-thread-empty',
    text: tr('Send a request to the active agents. Real delivery receipts, permission requests, and replies appear here.'),
  });
  private readonly modeButtons = new Map<IntelligenceMode, HTMLButtonElement>();
  private readonly modeDesc = h('p', { class: 'ic-mode-desc' });
  private readonly promptInput = h('textarea', {
    attrs: {
      id: 'ic-prompt',
      rows: '3',
      placeholder: tr('Write a request to send to the selected agents…'),
    },
  });
  private readonly coordMenu = new ChoiceMenu('ic-coordinator', tr('Coordinator'), [], value => {
    this.coordinatorId = value;
    this.render();
  }, { placement: 'up' });
  private readonly sendBtn = h('button', { type: 'submit', class: 'ic-send-btn', text: tr('Send to all') });
  private readonly composerStatus = h('p', { class: 'ic-composer-status', role: 'status', hidden: true });
  private readonly permSlot = h('div', { class: 'ic-perm-slot' });
  private readonly permCard: PermissionCard;
  private readonly synthBody = h('div', { class: 'ic-side-section' });
  private readonly synthBtn = h('button', {
    type: 'button',
    class: 'cp-quiet-button',
    text: tr('Ask coordinator for synthesis'),
  });
  private readonly tabButtons = new Map<MobileTab, HTMLButtonElement>();
  private readonly syncModeMotion: () => void;

  private mode: IntelligenceMode = 'split';
  private selectedIds = new Set<string>();
  private selectionTouched = false;
  private coordinatorId = '';
  private activeTab: MobileTab = 'thread';
  private sending = false;
  private synthesisSending = false;
  private lastDispatchAt = 0;
  private lastDispatchPrompt = '';
  private lastDispatchMode: IntelligenceMode = 'split';
  private lastCoordinatorId = '';
  private statusMessage = '';
  private statusError = false;
  private readonly receipts = new Map<string, DispatchReceipt>();
  private readonly replies = new Map<string, AgentReplySnapshot>();
  private readonly thread: IntelligenceThreadItem[] = [];
  private readonly streams = new Map<string, TranscriptStream>();
  private readonly pollTimers = new Set<ReturnType<typeof setTimeout>>();
  private teamSignature = '';
  private threadSignature = '';
  private coordSignature = '';
  private synthSignature = '';

  constructor(private readonly ctx: UiContext) {
    const title = tr('Intelligence Center');
    this.button = iconButton(INTELLIGENCE_CENTER_ICON, title, () => this.open());
    this.button.setAttribute('aria-controls', 'intelligence-center');
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-expanded', 'false');

    this.permCard = new PermissionCard(ctx);

    const recess = iconButton(ICONS.close, tr('Return to the office'), () => this.close(), 'ui-icon-btn--sm ic-close');

    const glyph = h('span', { class: 'ic-title-glyph', attrs: { 'aria-hidden': 'true' } });
    glyph.innerHTML = INTELLIGENCE_CENTER_TITLE_ICON;

    const header = h('header', { class: 'cp-window-bar' },
      h('div', { class: 'cp-window-title' },
        glyph,
        h('div', { class: 'ic-title-text' },
          h('h1', { text: title, attrs: { id: 'ic-window-title' } }),
          this.subtitle,
        ),
      ),
      h('div', { class: 'cp-window-tools' },
        this.ctx.store.mock ? h('span', { class: 'cp-simulation', text: tr('Simulation') }) : null,
        recess,
      ),
    );

    const mobileTabs = h('nav', { class: 'ic-mobile-tabs', role: 'tablist', attrs: { 'aria-label': tr('Panels') } },
      this.makeTab('team', tr('Participants')),
      this.makeTab('thread', tr('Thread')),
      this.makeTab('synth', tr('Synthesis')),
    );

    const teamPane = h('aside', { class: 'ic-team', attrs: { 'aria-label': tr('Participants') } },
      h('div', { class: 'ic-pane-head' }, h('h2', { text: tr('Participants') }), this.teamCount),
      attachScrollbar(this.teamList, tr('Participants')).el,
      h('p', {
        class: 'ic-team-note',
        text: tr('Each agent stays in its own session and project. Messages are sent directly through BitBuddies.'),
      }),
    );

    const modeSeg = h('div', { class: 'ui-seg ic-mode-seg', role: 'radiogroup', attrs: { 'aria-label': tr('Work mode') } });
    for (const mode of INTELLIGENCE_MODES) {
      const btn = h('button', {
        type: 'button',
        role: 'radio',
        class: 'ui-seg__opt',
        text: modeLabel(mode),
        attrs: { 'aria-checked': String(mode === this.mode) },
        on: { click: () => this.setMode(mode) },
      });
      this.modeButtons.set(mode, btn);
      modeSeg.append(btn);
    }
    this.syncModeMotion = attachSegmentedMotion(modeSeg);

    const composerForm = h('form', { class: 'ic-composer', attrs: { autocomplete: 'off' } },
      h('div', { class: 'ic-composer-head' },
        h('label', { text: tr('Request for all'), attrs: { for: 'ic-prompt' } }),
        modeSeg,
      ),
      this.modeDesc,
      this.promptInput,
      h('div', { class: 'ic-composer-bar' },
        h('div', { class: 'ic-coord-picker' }, h('span', { text: tr('Coordinator') }), this.coordMenu.el),
        this.sendBtn,
      ),
      this.composerStatus,
    );
    composerForm.addEventListener('submit', event => {
      event.preventDefault();
      void this.dispatchAll();
    });
    this.promptInput.addEventListener('input', () => this.syncSendState());
    this.promptInput.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void this.dispatchAll();
      }
    });

    const threadWrap = h('div', { class: 'ic-thread-scroll' }, this.threadList, this.threadEmpty);
    const mainPane = h('section', { class: 'ic-main', attrs: { 'aria-label': tr('Thread') } },
      h('div', {
        class: 'ic-honesty-banner',
        text: tr('Direct agent-to-agent messaging is not active yet. Use this center to dispatch to all selected sessions, track real replies and approvals, and send them to the coordinator for synthesis.'),
      }),
      attachScrollbar(threadWrap, tr('Thread')).el,
      composerForm,
    );

    this.synthBtn.addEventListener('click', () => { void this.requestSynthesis(); });
    const sideScroll = h('div', { class: 'ic-side-scroll' },
      h('section', { class: 'ic-side-section' },
        h('h3', { text: tr('Approvals') }),
        this.permSlot,
      ),
      h('section', { class: 'ic-side-section' },
        h('h3', { text: tr('Synthesis') }),
        this.synthBody,
        this.synthBtn,
      ),
    );
    const sidePane = h('aside', { class: 'ic-side', attrs: { 'aria-label': tr('Synthesis') } },
      attachScrollbar(sideScroll, tr('Synthesis')).el,
    );

    const body = h('div', { class: 'ic-body' }, teamPane, mainPane, sidePane);
    this.el = h('dialog', {
      class: 'cp-workspace ic-workspace',
      attrs: { id: 'intelligence-center', 'aria-labelledby': 'ic-window-title', 'data-tab': this.activeTab },
    }, h('div', { class: 'cp-window' }, header, mobileTabs, body));

    // The window unfolds out of the room's table and folds back into it (see wall-panel-motion).
    this.shell = new PopupShell(this.el, () => this.close(), true, { motion: 'unfold', content: () => [mobileTabs, body] });
    this.el.addEventListener('close', () => {
      this.button.setAttribute('aria-expanded', 'false');
      this.closeStreams();
      this.ctx.invalidate();
    });
    this.el.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      this.close();
    });
  }

  mountTerminal(terminal: OfficeSurfaceWorld): void {
    const label = tr('Intelligence Center');
    const launch = h('button', {
      type: 'button',
      class: 'ui-meeting-launch ic-terminal-launch',
      title: label,
      hidden: true,
      attrs: { 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-controls': this.el.id },
    });
    mountOfficeSurface(this.ctx.root, launch);
    let position: Rect | null = null;
    terminal.onPosition(rect => {
      const previous = position;
      position = rect;
      setHidden(launch, !position);
      if (!position || (position.x === previous?.x && position.y === previous.y
        && position.w === previous.w && position.h === previous.h)) return;
      const { x, y, w, h: height } = position;
      launch.style.left = `${x + w / 2}px`;
      launch.style.top = `${y + height / 2}px`;
      launch.style.width = `${w}px`;
      launch.style.height = `${height}px`;
      launch.style.setProperty('--meeting-asset-w', `${w}px`);
      launch.style.setProperty('--meeting-asset-h', `${height}px`);
    });
    launch.addEventListener('click', () => {
      if (position) this.open({ rect: position, approach: terminal.approach, track: () => position });
    });
  }

  open(origin?: PopupOrigin, draft?: string): void {
    if (draft !== undefined && draft.trim()) {
      this.promptInput.value = draft;
    }
    if (!this.el.open) {
      this.shell.show(origin);
      this.button.setAttribute('aria-expanded', 'true');
    }
    this.render();
    this.ensureStreams();
    this.promptInput.focus();
  }

  private close(animate = true): void {
    this.coordMenu.dismiss(false, true);
    this.closeStreams();
    this.shell.close(!animate);
  }

  private makeTab(tab: MobileTab, label: string): HTMLButtonElement {
    const btn = h('button', {
      type: 'button',
      role: 'tab',
      text: label,
      attrs: { 'aria-selected': String(tab === this.activeTab) },
      on: {
        click: () => {
          this.activeTab = tab;
          this.el.dataset.tab = tab;
          for (const [key, item] of this.tabButtons) setAttr(item, 'aria-selected', String(key === tab));
        },
      },
    });
    this.tabButtons.set(tab, btn);
    return btn;
  }

  private setMode(mode: IntelligenceMode): void {
    this.mode = mode;
    for (const [key, btn] of this.modeButtons) setAttr(btn, 'aria-checked', String(key === mode));
    this.syncModeMotion();
    setText(this.modeDesc, modeDescription(mode));
  }

  private participants(): IntelligenceParticipant[] {
    const { store } = this.ctx;
    return collectParticipants(store.snapshot, {
      enabled: store.mock || Boolean(store.snapshot?.meta.messages),
      local: store.mock || access().messages,
      replaying: store.replaying,
    });
  }

  private syncSelection(list: readonly IntelligenceParticipant[]): IntelligenceParticipant[] {
    const eligible = list.filter(item => item.canReceive);
    const eligibleIds = new Set(eligible.map(item => item.id));
    for (const id of [...this.selectedIds]) {
      if (!eligibleIds.has(id)) this.selectedIds.delete(id);
    }
    if (!this.selectionTouched && this.selectedIds.size === 0) {
      for (const item of eligible) this.selectedIds.add(item.id);
    }
    const chosen = eligible.filter(item => this.selectedIds.has(item.id));
    if (!chosen.some(item => item.id === this.coordinatorId)) {
      this.coordinatorId = chosen[0]?.id ?? eligible[0]?.id ?? '';
    }
    return chosen;
  }

  render(): void {
    if (!this.el.open) return;
    const list = this.participants();
    const chosen = this.syncSelection(list);
    const eligibleCount = list.filter(item => item.canReceive).length;

    setText(this.subtitle, tr('Intelligence room · {0} active agents ({1} ready to receive)', [list.length, eligibleCount]));
    setText(this.teamCount, String(list.length));
    setText(this.modeDesc, modeDescription(this.mode));
    this.syncModeMotion();

    this.renderTeam(list);
    this.renderCoordinator(chosen);
    this.renderThread();
    this.renderPermissions(list);
    this.renderSynthesis(list);
    this.syncSendState(chosen);
  }

  private renderTeam(list: readonly IntelligenceParticipant[]): void {
    const now = this.ctx.now();
    const signature = JSON.stringify(list.map(item => {
      const receipt = this.receipts.get(item.id);
      return [
        item.id, item.agent.name, item.projectName, item.agent.status, item.provider,
        item.canReceive, item.unavailableReason, this.selectedIds.has(item.id),
        item.id === this.coordinatorId, receipt?.status, receipt?.error, !!item.agent.permission,
      ];
    }));
    if (signature === this.teamSignature) return;
    this.teamSignature = signature;

    if (!list.length) {
      this.teamList.replaceChildren(h('p', {
        class: 'ic-side-empty',
        text: tr('No active agents in the office right now. Start a session in the Project Center first.'),
      }));
      return;
    }

    this.teamList.replaceChildren(...list.map(item => {
      const selected = this.selectedIds.has(item.id);
      const card = h('div', {
        class: `ic-agent-card${selected ? ' ic-agent-card--selected' : ''}${!item.canReceive ? ' ic-agent-card--disabled' : ''}`,
      });
      const checkbox = h('input', {
        type: 'checkbox',
        class: 'ic-agent-check',
        attrs: { 'aria-label': tr('Include {0}', [item.agent.name]) },
      });
      checkbox.checked = selected;
      checkbox.disabled = !item.canReceive;
      checkbox.addEventListener('change', () => {
        this.selectionTouched = true;
        if (checkbox.checked) this.selectedIds.add(item.id);
        else this.selectedIds.delete(item.id);
        this.render();
      });

      const avatar = createAvatarPlaceholder('sm');
      updateAvatar(avatar, item.agent, 'sm');
      const account = this.ctx.account(item.agent.account);
      setStyleVar(avatar, '--acc', account?.color ?? '#8b98b3');

      const nameRow = h('div', { class: 'ic-agent-name-row' },
        h('span', { class: 'ic-agent-name', text: item.agent.name }),
        item.id === this.coordinatorId ? h('span', { class: 'ic-coord-badge', text: tr('Coordinator') }) : null,
      );
      const providerTag = createProviderTag('ui-prov--xs');
      updateProviderTag(providerTag, item.provider, account?.name ?? '');

      const dot = createStatusDot();
      updateStatusDot(dot, item.agent.status);
      const openBtn = h('button', {
        type: 'button',
        class: 'ic-agent-open',
        text: tr('Open chat'),
        on: {
          click: () => {
            this.close(false);
            this.ctx.select({ type: 'agent', id: item.id }, { focus: true });
          },
        },
      });

      card.append(
        h('div', { class: 'ic-agent-top' },
          checkbox,
          avatar,
          h('div', { class: 'ic-agent-meta' },
            nameRow,
            h('div', { class: 'ic-agent-project', text: item.projectName }),
          ),
          providerTag,
        ),
        h('div', { class: 'ic-agent-foot' },
          h('span', { class: 'ic-agent-state' }, dot, h('span', { text: statusLabel(item.agent.status) })),
          openBtn,
        ),
      );

      const receipt = this.receipts.get(item.id);
      if (receipt) {
        const text = sendStatusText({ phase: receipt.status, error: receipt.error, at: receipt.updatedAt }, now, item.provider)
          || (receipt.status === 'delivered' ? tr('Delivered') : receipt.status);
        const cls = receipt.status === 'delivered' ? ' ic-agent-receipt--ok'
          : receipt.status === 'failed' ? ' ic-agent-receipt--err' : '';
        card.append(h('p', { class: `ic-agent-receipt${cls}`, text }));
      } else if (!item.canReceive && item.unavailableReason) {
        card.append(h('p', { class: 'ic-agent-receipt', text: item.unavailableReason }));
      }
      return card;
    }));
  }

  private renderCoordinator(chosen: readonly IntelligenceParticipant[]): void {
    const options = chosen.map(item => ({ value: item.id, label: `${item.agent.name} · ${item.projectName}` }));
    const signature = JSON.stringify([options, this.coordinatorId]);
    if (signature === this.coordSignature) return;
    this.coordSignature = signature;
    this.coordMenu.setOptions(options, this.coordinatorId);
    this.coordMenu.setDisabled(options.length === 0 || this.sending);
  }

  private renderThread(): void {
    setHidden(this.threadEmpty, this.thread.length > 0);
    const signature = JSON.stringify(this.thread);
    if (signature === this.threadSignature) return;
    this.threadSignature = signature;

    this.threadList.replaceChildren(...this.thread.map(item => {
      const li = h('li', {
        class: `ic-entry${item.kind === 'dispatch' ? ' ic-entry--dispatch' : ''}${item.kind === 'reply' ? ' ic-entry--reply' : ''}${item.kind === 'delivery' && item.status === 'failed' ? ' ic-entry--failed' : ''}`,
      });
      const time = formatClock(item.at);
      if (item.kind === 'dispatch') {
        li.append(
          h('div', { class: 'ic-entry-head' },
            h('span', { class: 'ic-entry-who' },
              h('span', { class: 'ic-entry-tag', text: modeLabel(item.mode) }),
              h('span', { text: tr('Sent to {0} agents · Coordinator: {1}', [item.recipientCount, item.coordinatorName]) }),
            ),
            h('time', { text: time }),
          ),
          h('p', { class: 'ic-entry-body', text: item.prompt }),
        );
      } else if (item.kind === 'delivery') {
        li.append(
          h('div', { class: 'ic-entry-head' },
            h('span', { class: 'ic-entry-who' },
              h('span', { class: 'ic-entry-tag', text: item.status === 'delivered' ? tr('Delivered') : tr('Failed') }),
              h('span', { text: `${item.agentName} · ${item.projectName}` }),
            ),
            h('time', { text: time }),
          ),
          h('p', { class: 'ic-entry-body', text: item.detail }),
        );
      } else if (item.kind === 'reply') {
        li.append(
          h('div', { class: 'ic-entry-head' },
            h('span', { class: 'ic-entry-who' },
              h('span', { class: 'ic-entry-tag', text: item.isCoordinator ? tr('Coordinator') : tr('Reply') }),
              h('span', { text: `${item.agentName} · ${item.projectName}` }),
            ),
            h('time', { text: time }),
          ),
          h('p', { class: 'ic-entry-body', text: item.text }),
        );
      } else {
        li.append(
          h('div', { class: 'ic-entry-head' },
            h('span', { class: 'ic-entry-who' },
              h('span', { class: 'ic-entry-tag', text: tr('Synthesis') }),
              h('span', { text: tr('Requested from {0} with {1} replies', [item.coordinatorName, item.replyCount]) }),
            ),
            h('time', { text: time }),
          ),
        );
      }
      return li;
    }));
  }

  private renderPermissions(list: readonly IntelligenceParticipant[]): void {
    const waiting = permissionAgents(list.map(item => item.agent));
    const first: AgentInfo | undefined = waiting[0];
    if (!first) {
      this.permSlot.replaceChildren(h('p', {
        class: 'ic-side-empty',
        text: tr('No pending permission requests from the active agents.'),
      }));
      return;
    }
    if (this.permCard.el.parentElement !== this.permSlot) {
      this.permSlot.replaceChildren(
        h('div', {
          class: 'ic-perm-banner',
          text: tr('{0} needs your approval ({1} pending)', [first.name, waiting.length]),
        }),
        this.permCard.el,
      );
    }
    this.permCard.render(first);
  }

  private renderSynthesis(list: readonly IntelligenceParticipant[]): void {
    const byId = new Map(list.map(item => [item.id, item]));
    const coordinator = byId.get(this.lastCoordinatorId || this.coordinatorId);
    const collected = [...this.replies.entries()]
      .map(([agentId, reply]) => {
        const participant = byId.get(agentId);
        return participant ? { agentId, participant, reply } : undefined;
      })
      .filter((entry): entry is NonNullable<typeof entry> => !!entry)
      .sort((a, b) => a.reply.at - b.reply.at);

    const signature = JSON.stringify([
      coordinator?.id,
      this.lastDispatchAt,
      this.synthesisSending,
      collected.map(item => [item.agentId, item.reply.entryId, item.reply.at]),
    ]);
    if (signature !== this.synthSignature) {
      this.synthSignature = signature;
      if (!collected.length) {
        this.synthBody.replaceChildren(h('p', {
          class: 'ic-side-empty',
          text: this.lastDispatchAt
            ? tr('Waiting for real replies from the selected agents. As soon as they reply, you can forward them to the coordinator for synthesis.')
            : tr('Once you send a request and the agents reply, their real outputs appear here so the coordinator can synthesize them.'),
        }));
      } else {
        this.synthBody.replaceChildren(...collected.map(item =>
          h('div', { class: 'ic-synth-card' },
            h('strong', { text: `${item.participant.agent.name} · ${item.participant.projectName}` }),
            h('p', { class: 'ic-synth-text', text: item.reply.text }),
          ),
        ));
      }
    }

    const canSynthesize = !!coordinator?.canReceive && collected.length > 0 && !this.synthesisSending && !this.sending;
    this.synthBtn.disabled = !canSynthesize;
    setText(this.synthBtn, this.synthesisSending ? tr('Sending to coordinator…') : tr('Ask coordinator for synthesis'));
  }

  private syncSendState(chosen?: readonly IntelligenceParticipant[]): void {
    const selected = chosen ?? this.syncSelection(this.participants());
    const ready = selected.length > 0 && canSend(this.promptInput.value) && !this.sending;
    this.sendBtn.disabled = !ready;
    setText(this.sendBtn, this.sending
      ? tr('Sending…')
      : selected.length === 1 ? tr('Send to 1 agent') : tr('Send to {0} agents', [selected.length]));
    setText(this.composerStatus, this.statusMessage);
    setHidden(this.composerStatus, !this.statusMessage);
    this.composerStatus.classList.toggle('ic-composer-status--error', this.statusError);
  }

  private async dispatchAll(): Promise<void> {
    const list = this.participants();
    const chosen = this.syncSelection(list);
    const raw = this.promptInput.value.trim();
    if (!chosen.length || !canSend(raw) || this.sending) return;
    const coordinator = chosen.find(item => item.id === this.coordinatorId) ?? chosen[0];

    this.sending = true;
    this.statusError = false;
    this.statusMessage = tr('Sending request to {0} agents…', [chosen.length]);
    const now = Date.now();
    this.lastDispatchAt = now;
    this.lastDispatchPrompt = raw;
    this.lastDispatchMode = this.mode;
    this.lastCoordinatorId = coordinator.id;
    this.replies.clear();
    this.receipts.clear();
    this.thread.push({
      id: `dispatch-${now}`,
      kind: 'dispatch',
      at: now,
      mode: this.mode,
      prompt: raw,
      coordinatorName: coordinator.agent.name,
      recipientCount: chosen.length,
    });
    this.promptInput.value = '';
    this.render();
    this.ensureStreams(chosen);

    let okCount = 0;
    let failCount = 0;
    await Promise.all(chosen.map(async recipient => {
      this.receipts.set(recipient.id, {
        agentId: recipient.id,
        agentName: recipient.agent.name,
        projectName: recipient.projectName,
        status: 'sending',
        updatedAt: Date.now(),
      });
      this.render();
      const message = buildDispatchPrompt({
        mode: this.mode,
        prompt: raw,
        recipient,
        coordinator,
        participants: chosen,
      });
      try {
        const result = await this.ctx.store.sendMessage(recipient.id, message);
        if ('error' in result) {
          failCount++;
          this.recordReceipt(recipient, {
            agentId: recipient.id,
            agentName: recipient.agent.name,
            projectName: recipient.projectName,
            status: 'failed',
            error: result.error,
            updatedAt: Date.now(),
          });
          return;
        }
        okCount++;
        this.recordReceipt(recipient, {
          agentId: recipient.id,
          agentName: recipient.agent.name,
          projectName: recipient.projectName,
          messageId: result.message.id,
          status: result.message.status,
          error: result.message.error,
          updatedAt: result.message.updatedAt,
        });
        if (!isSettled(result.message.status)) {
          this.pollReceipt(recipient, result.message);
        }
      } catch (error) {
        failCount++;
        this.recordReceipt(recipient, {
          agentId: recipient.id,
          agentName: recipient.agent.name,
          projectName: recipient.projectName,
          status: 'failed',
          error: error instanceof Error ? error.message : tr('unknown error'),
          updatedAt: Date.now(),
        });
      }
    }));

    this.sending = false;
    this.statusError = failCount > 0 && okCount === 0;
    this.statusMessage = failCount === 0
      ? tr('Request sent to {0} agents.', [okCount])
      : tr('Sent to {0} agents; {1} failed.', [okCount, failCount]);
    this.render();
    this.ctx.invalidate();
  }

  private recordReceipt(recipient: IntelligenceParticipant, receipt: DispatchReceipt): void {
    const previous = this.receipts.get(recipient.id);
    this.receipts.set(recipient.id, receipt);
    if (receipt.status === 'delivered' && previous?.status !== 'delivered') {
      this.thread.push({
        id: `delivered-${recipient.id}-${receipt.updatedAt}`,
        kind: 'delivery',
        at: receipt.updatedAt,
        agentId: recipient.id,
        agentName: recipient.agent.name,
        projectName: recipient.projectName,
        status: 'delivered',
        detail: tr('Message delivered to the session.'),
      });
    } else if (receipt.status === 'failed' && previous?.status !== 'failed') {
      this.thread.push({
        id: `failed-${recipient.id}-${receipt.updatedAt}`,
        kind: 'delivery',
        at: receipt.updatedAt,
        agentId: recipient.id,
        agentName: recipient.agent.name,
        projectName: recipient.projectName,
        status: 'failed',
        detail: receipt.error || tr('Not delivered.'),
      });
    }
    this.render();
  }

  private pollReceipt(recipient: IntelligenceParticipant, initial: OutboxMessage): void {
    const started = Date.now();
    const tick = async () => {
      const elapsed = Date.now() - started;
      if (elapsed >= POLL_LIMIT_MS) {
        this.recordReceipt(recipient, {
          agentId: recipient.id,
          agentName: recipient.agent.name,
          projectName: recipient.projectName,
          messageId: initial.id,
          status: 'failed',
          error: timeoutError(recipient.provider),
          updatedAt: Date.now(),
        });
        return;
      }
      try {
        const latest = await this.ctx.store.messageStatus(initial.id);
        if (!latest) return;
        this.recordReceipt(recipient, {
          agentId: recipient.id,
          agentName: recipient.agent.name,
          projectName: recipient.projectName,
          messageId: latest.id,
          status: latest.status,
          error: latest.error,
          updatedAt: latest.updatedAt,
        });
        if (!isSettled(latest.status)) schedule();
      } catch {
        schedule();
      }
    };
    const schedule = () => {
      const timer = setTimeout(() => {
        this.pollTimers.delete(timer);
        void tick();
      }, pollDelay(Date.now() - started));
      this.pollTimers.add(timer);
    };
    schedule();
  }

  private async requestSynthesis(): Promise<void> {
    const list = this.participants();
    const byId = new Map(list.map(item => [item.id, item]));
    const coordinator = byId.get(this.lastCoordinatorId || this.coordinatorId);
    if (!coordinator?.canReceive || this.synthesisSending || this.replies.size === 0) return;

    const replies = [...this.replies.entries()]
      .map(([agentId, reply]) => {
        const participant = byId.get(agentId);
        return participant ? { agentName: participant.agent.name, projectName: participant.projectName, text: reply.text } : undefined;
      })
      .filter((entry): entry is NonNullable<typeof entry> => !!entry);
    if (!replies.length) return;

    this.synthesisSending = true;
    this.render();
    try {
      const prompt = buildSynthesisPrompt({
        mode: this.lastDispatchMode,
        originalPrompt: this.lastDispatchPrompt,
        coordinator,
        replies,
      });
      const result = await this.ctx.store.sendMessage(coordinator.id, prompt);
      if ('error' in result) {
        this.statusError = true;
        this.statusMessage = tr('Could not ask coordinator for synthesis: {0}', [result.error]);
      } else {
        this.statusError = false;
        this.statusMessage = tr('Synthesis requested from {0}.', [coordinator.agent.name]);
        this.thread.push({
          id: `synth-${Date.now()}`,
          kind: 'synthesis_request',
          at: Date.now(),
          coordinatorId: coordinator.id,
          coordinatorName: coordinator.agent.name,
          replyCount: replies.length,
        });
      }
    } finally {
      this.synthesisSending = false;
      this.render();
      this.ctx.invalidate();
    }
  }

  private ensureStreams(targets?: readonly IntelligenceParticipant[]): void {
    if (!this.el.open || this.ctx.store.mock || this.ctx.store.replaying || !this.lastDispatchAt) return;
    const list = targets ?? this.participants().filter(item => this.selectedIds.has(item.id));
    const wanted = new Set(list.map(item => item.id));
    for (const [id, stream] of this.streams) {
      if (!wanted.has(id)) {
        stream.close();
        this.streams.delete(id);
      }
    }
    for (const participant of list) {
      if (this.streams.has(participant.id)) continue;
      const stream = new TranscriptStream({
        state: () => {},
        snapshot: frame => this.ingestEntries(participant, frame.entries),
        append: entries => this.ingestEntries(participant, entries),
      });
      this.streams.set(participant.id, stream);
      stream.open(terminalUrl(participant.id));
    }
  }

  private ingestEntries(participant: IntelligenceParticipant, entries: readonly TerminalEntry[]): void {
    if (!this.lastDispatchAt) return;
    const latest = extractLatestAssistantReply(entries, this.lastDispatchAt);
    if (!latest) return;
    const previous = this.replies.get(participant.id);
    if (previous?.entryId === latest.entryId && previous.text === latest.text) return;
    this.replies.set(participant.id, latest);
    const existingIndex = this.thread.findIndex(item => item.kind === 'reply' && item.id === `reply-${participant.id}-${latest.entryId}`);
    const entry: IntelligenceThreadItem = {
      id: `reply-${participant.id}-${latest.entryId}`,
      kind: 'reply',
      at: latest.at,
      agentId: participant.id,
      agentName: participant.agent.name,
      projectName: participant.projectName,
      text: latest.text,
      isCoordinator: participant.id === this.lastCoordinatorId,
    };
    if (existingIndex >= 0) this.thread[existingIndex] = entry;
    else this.thread.push(entry);
    this.render();
    this.ctx.invalidate();
  }

  private closeStreams(): void {
    for (const stream of this.streams.values()) stream.close();
    this.streams.clear();
    for (const timer of this.pollTimers) clearTimeout(timer);
    this.pollTimers.clear();
  }
}
