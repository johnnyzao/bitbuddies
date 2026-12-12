import { drawIntelligenceCharacters, INTELLIGENCE_DRAW_SIZE, MAX_INTELLIGENCE_AGENTS, type IntelligenceCharacter,
  type IntelligenceEvent, type IntelligencePick, type IntelligenceRun, type IntelligenceState } from '../../../shared/intelligence';
import { tr } from '../../../shared/i18n';
import type { Rect } from '../art/api';
import { access, onAccessChange, ownerAccess } from '../net/access';
import type { OfficeSurfaceWorld } from '../world';
import type { TerminalPanel } from './terminal';
import type { TeamComposer } from './composer';
import { openIntelligenceChat } from './chat-window-link';
import { IntelligenceDraw } from './intelligence-draw';
import { createAvatar } from './avatar';
import { ChatModelControls } from './chat-model-controls';
import { CodexWorkspace } from './codex-workspace';
import type { UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { formatClock } from './format';
import { ICONS } from './icons';
import { demoIntelligenceState, IntelligenceDemo } from './intelligence-demo';
import { INTELLIGENCE_CENTER_ICON, INTELLIGENCE_CENTER_TITLE_ICON } from './office-menu-art';
import { mountOfficeSurface } from './office-surface-launch';
import { effortLabel } from './project-effort';
import { PROVIDER_NAME } from './provider';
import { createAccountMark, updateEngineMark } from './widgets';
import './intelligence-center.css';

type Reel = IntelligencePick & { chosen: boolean; held?: boolean; card?: HTMLElement; model?: ChatModelControls; controls?: AbortController };
const endpoint = '/api/intelligence';

class TableRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function request<T>(path = '', method = 'GET', body?: object): Promise<T> {
  const res = await fetch(endpoint + path, { method, cache: 'no-store', credentials: 'same-origin',
    signal: AbortSignal.timeout(8500), ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const value = await res.json().catch(() => undefined);
  if (!res.ok || !value) throw new TableRequestError(res.status, value?.error ?? '');
  return value as T;
}

function failure(cause: unknown): string {
  if (!(cause instanceof TableRequestError)) return tr('Could not confirm the action. The table will refresh before you can retry.');
  if (cause.status === 403) return tr('The Intelligence Center is unavailable.');
  switch (cause.message) {
    case 'An Intelligence team already holds the table': return tr('Another team already holds the table.');
    case 'A selected character is already in the office': return tr('A selected character is already in the office. Draw a replacement.');
    case 'A selected engine is offline': return tr('A selected engine is offline.');
    default: return tr('The table did not accept the action. Check the project and team.');
  }
}

const engineMark = (engine: IntelligencePick['engine']) => {
  const mark = createAccountMark();
  updateEngineMark(mark, engine);
  return mark;
};

function selectOption(label: string, value: string): HTMLOptionElement {
  return h('option', { text: label, attrs: { value } });
}

export class IntelligenceCenter {
  readonly button: HTMLButtonElement;
  readonly el: HTMLElement;
  private terminal?: TerminalPanel;
  private selected = false;
  private details = false;
  private readonly messages = iconButton(INTELLIGENCE_CENTER_ICON, tr('Team messages'), () => {
    this.details = true;
    this.render();
    this.el.querySelector<HTMLButtonElement>('.ic-close')?.focus();
  }, 'ic-show-team');
  private readonly sessions = iconButton(ICONS.sidebar, tr('Sessions'), () => this.openSessions?.(), 'ic-sessions');
  private openSessions?: () => void;
  private readonly workspace: CodexWorkspace;
  private readonly demo?: IntelligenceDemo;

  private readonly subtitle = h('p', { class: 'ic-title-sub' });
  private readonly count = h('span', { class: 'ic-count' });
  private readonly participants = h('div', { class: 'ic-team-list' });
  private readonly picker = h('section', { class: 'ic-draw', hidden: true, attrs: { 'aria-label': tr('Choose new agents') } });
  private readonly reels = h('div', { class: 'ic-reels' });
  private readonly drawButton = h('button', { type: 'button', class: 'cp-quiet-button ic-open-picker',
    text: tr('Choose new agents'), attrs: { 'aria-expanded': 'false' }, on: { click: () => this.openPicker() } });
  private readonly machine = new IntelligenceDraw(() => this.spin(), i => {
    const option = this.options[i];
    if (!option || this.rolling) return;
    option.held = !option.held;
    this.machine.mark(i, option.held);
    this.paintControls();
  });
  private readonly add = h('button', { type: 'button', class: 'ic-send-btn', text: tr('Add chosen agents'),
    on: { click: () => this.addAgents() } });
  private readonly project = h('select', { attrs: { id: 'ic-project' } });
  private readonly end = h('button', { type: 'button', class: 'cp-quiet-button', text: tr('Release table'),
    on: { click: () => { void this.release(); } } });
  private readonly prompt = h('textarea', { attrs: { id: 'ic-prompt', rows: 3, maxlength: 3500,
    placeholder: tr('Write to the orchestrator…') } });
  private readonly send = h('button', { type: 'submit', class: 'ic-send-btn' });
  private readonly status = h('p', { class: 'ic-composer-status', role: 'status' });
  private readonly exchange = h('ol', { class: 'ic-thread', attrs: { 'aria-live': 'polite' } });
  private readonly emptyExchange = h('p', { class: 'ic-thread-empty', text: tr('Messages between team members will appear here.') });
  private readonly projectField: HTMLElement;

  private state?: IntelligenceState;
  private run: IntelligenceRun | null = null;
  private roster: IntelligencePick[] = [];
  private leader: number | undefined;
  private options: Reel[] = [];
  private candidateLeader: number | undefined;
  private rolling = false;
  private working = false;
  private timer?: number;
  private poll?: Promise<void>;
  private initialPoll = false;
  private generation = 0;
  private projectSignature = '';
  private rosterSignature = '';
  private eventSignature = '';
  private feedback = '';
  private unresolved?: { key: string; fingerprint: string };

  constructor(private readonly ctx: UiContext) {
    const title = tr('Intelligence Center');
    ctx.openIntelligence = () => this.terminal ? this.open() : openIntelligenceChat(ctx.store.mock);
    this.workspace = new CodexWorkspace(ctx);
    if (ctx.store.mock) this.demo = new IntelligenceDemo(run => this.acceptRun(run), ctx.signal);
    this.button = iconButton(INTELLIGENCE_CENTER_ICON, title, () => { openIntelligenceChat(ctx.store.mock); });
    this.messages.hidden = true;
    const glyph = h('span', { class: 'ic-title-glyph', attrs: { 'aria-hidden': 'true' } });
    glyph.innerHTML = INTELLIGENCE_CENTER_TITLE_ICON;
    const recess = iconButton(ICONS.close, tr('Close'), () => this.dismiss(), 'ui-icon-btn--sm ic-close');
    const bar = h('header', { class: 'cp-window-bar' },
      h('div', { class: 'cp-window-title' }, this.sessions, glyph,
        h('div', { class: 'ic-title-text' }, h('h1', { text: title, attrs: { id: 'ic-window-title' } }), this.subtitle)),
      h('div', { class: 'cp-window-tools' }, this.demo && h('span', { class: 'cp-simulation', text: tr('Simulation') }),
        recess));
    const pickerClose = iconButton(ICONS.close, tr('Close'), () => this.closePicker(), 'ui-icon-btn--sm');
    this.picker.append(h('header', { class: 'ic-draw-head' }, h('strong', { text: tr('Choose new agents') }), pickerClose),
      this.machine.el,
      h('p', { class: 'ic-hold-tip', text: tr('Click a character to keep them for the next draw.') }),
      this.reels, h('div', { class: 'ic-draw-actions' }, this.add));
    const team = h('aside', { class: 'ic-team', attrs: { id: 'ic-team', 'aria-label': tr('Participants') } },
      h('div', { class: 'ic-pane-head' }, h('h2', { text: tr('Participants') }), this.count),
      h('div', { class: 'ic-team-scroll' }, this.participants), this.end);
    this.projectField = h('div', { class: 'ic-project-field' },
      h('label', { text: tr('Project'), attrs: { for: this.project.id } }), this.project);
    const form = h('form', { class: 'ic-composer', on: { submit: e => { e.preventDefault(); void this.submit(); } } },
      h('label', { class: 'ic-composer-head', text: tr('Orchestrator'), attrs: { for: this.prompt.id } }),
      this.prompt, h('div', { class: 'ic-composer-bar' }, this.send), this.status);
    this.prompt.addEventListener('input', () => this.paintControls());
    this.prompt.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void this.submit(); }
    });
    this.project.addEventListener('change', () => {
      for (const option of this.options) option.model?.syncKey(option.engine, this.key(option));
      this.paintControls();
    });
    const chat = h('section', { class: 'ic-main' }, this.projectField, this.drawButton, this.picker, form);
    const exchanges = h('aside', { class: 'ic-side', attrs: { id: 'ic-synth', 'aria-label': tr('Team messages') } },
      h('div', { class: 'ic-pane-head' }, h('h2', { text: tr('Team messages') })),
      h('div', { class: 'ic-side-scroll' }, this.exchange, this.emptyExchange));
    const body = h('div', { class: 'ic-body' }, team, chat, exchanges);
    this.el = h('section', { class: 'cp-workspace ic-workspace', hidden: true, attrs: {
      id: 'intelligence-center', 'aria-labelledby': 'ic-window-title',
    } }, bar, body);
    this.el.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.stopPropagation();
        this.dismiss();
      }
    });
    const unsubscribe = onAccessChange(() => { this.initialPoll = false; this.render(); });
    ctx.signal?.addEventListener('abort', () => {
      unsubscribe();
      clearTimeout(this.timer);
      this.closePicker();
    }, { once: true });
  }

  mountTerminal(terminal: OfficeSurfaceWorld): void {
    const label = tr('Intelligence Center');
    const launch = h('button', { type: 'button', class: 'ui-meeting-launch ic-terminal-launch', hidden: true,
      title: label, attrs: { 'aria-label': label } });
    mountOfficeSurface(this.ctx.root, launch);
    let position: Rect | null = null;
    terminal.onPosition(rect => {
      const previous = position;
      position = rect;
      setHidden(launch, !rect || this.ctx.store.replaying);
      if (!rect || (previous && rect.x === previous.x && rect.y === previous.y && rect.w === previous.w && rect.h === previous.h)) return;
      const { x, y, w, h: height } = rect;
      Object.assign(launch.style, { left: `${x + w / 2}px`, top: `${y + height / 2}px`, width: `${w}px`, height: `${height}px` });
      launch.style.setProperty('--meeting-asset-w', `${w}px`);
      launch.style.setProperty('--meeting-asset-h', `${height}px`);
    });
    launch.addEventListener('click', () => {
      if (position) openIntelligenceChat(this.ctx.store.mock);
    });
  }

  connect(terminal: TerminalPanel, sessions: () => void, playSound?: (last: boolean) => void): void {
    this.machine.playSound = playSound;
    this.terminal = terminal;
    this.openSessions = sessions;
    terminal.addBarControl(this.messages);
  }

  get forming(): boolean { return this.selected && !this.run; }

  open(): void {
    if (!this.terminal || !this.allowed()) {
      this.ctx.announce(tr('The Intelligence Center is unavailable.'));
      return;
    }
    this.selected = true;
    this.details = false;
    if (!this.run) {
      this.terminal.close();
      if (this.demo) this.state = demoIntelligenceState(this.ctx, null);
      if (this.picker.hidden && !this.roster.length) this.openPicker();
    }
    this.followTeam();
    void this.refresh();
    if (!this.demo) void this.workspace.retry();
    this.render();
    this.ctx.invalidate();
  }

  leave(): void {
    this.selected = false;
    this.details = false;
    this.messages.hidden = true;
    this.el.hidden = true;
  }

  private dismiss(): void {
    if (this.details) {
      this.details = false;
      this.render();
      this.messages.focus();
    } else this.leave();
    this.ctx.invalidate();
  }

  private followTeam(): void {
    if (!this.selected || !this.terminal || !this.run) return;
    const run = this.run;
    this.terminal.showTeam(run, this.sendTurn(run));
  }

  private sendTurn(run: IntelligenceRun): TeamComposer['send'] {
    return async (agentId, text, images, settings) => {
      if (run.id !== this.run?.id || !this.allowed() || run.failed) return { error: tr('The Intelligence Center is unavailable.') };
      const requestId = crypto.randomUUID();
      const createdAt = Date.now();
      this.generation++;
      try {
        const updated = this.demo
          ? this.demo.submit(run.project, [], undefined, text)
          : await request<IntelligenceRun>('/' + encodeURIComponent(run.id), 'POST', { text, images, settings, requestId });
        if (this.run?.id === run.id && updated.revision >= this.run.revision) this.acceptRun(updated);
        return { message: { id: requestId, status: 'delivered', agentId, createdAt, updatedAt: Date.now() } };
      } catch (cause) {
        if (cause instanceof TableRequestError && cause.status < 500) return { error: failure(cause) };
        throw cause;
      } finally { void this.refresh(); }
    };
  }

  render(): void {
    if (this.ctx.signal?.aborted) return;
    if (!this.allowed()) {
      clearTimeout(this.timer);
      this.initialPoll = false;
      this.state = undefined;
      if (this.run) this.acceptRun(null);
      this.leave();
    } else if (!this.initialPoll) {
      this.initialPoll = true;
      void this.refresh();
    }
    if (this.selected && this.terminal?.isOpen && (!this.run || this.terminal.teamId !== this.run.id)) this.leave();
    if (this.selected && this.run && !this.terminal?.isOpen) this.leave();
    this.messages.hidden = !this.selected || !this.run;
    this.el.hidden = !this.selected || (!!this.run && !this.details);
    if (this.el.hidden) return;
    this.el.dataset.active = String(!!this.run);
    this.paintProjects();
    this.paintRoster();
    this.paintEvents();
    this.paintControls();
  }

  private allowed(): boolean {
    const policy = access();
    return !this.ctx.store.replaying && (!!this.demo || ownerAccess(policy) && policy.messages && policy.terminal && policy.spawn);
  }

  private refresh(): Promise<void> {
    if (!this.allowed() || this.ctx.signal?.aborted) return Promise.resolve();
    if (this.poll) return this.poll;
    clearTimeout(this.timer);
    if (this.demo) {
      this.state = demoIntelligenceState(this.ctx, this.demo.run);
      this.render();
      return Promise.resolve();
    }
    const generation = this.generation;
    const begun = request<IntelligenceState>().then(state => {
      if (!this.allowed() || generation !== this.generation || this.working) return;
      this.state = state;
      if (this.unresolved && state.run) {
        this.unresolved = undefined;
        this.prompt.value = '';
        this.feedback = '';
      }
      this.acceptRun(state.run);
    }).catch(cause => {
      if (!this.state) this.feedback = failure(cause);
    }).finally(() => {
      if (this.poll === begun) this.poll = undefined;
      this.render();
      // Other tabs can reserve the table and join its visual view.
      if (this.allowed() && !this.ctx.signal?.aborted) this.timer = window.setTimeout(
        () => { void this.refresh(); }, this.selected || this.run ? 1700 : 6500);
    });
    return this.poll = begun;
  }

  private acceptRun(run: IntelligenceRun | null): void {
    if (run?.id !== this.run?.id) {
      if (run) { this.roster = []; this.leader = undefined; }
      this.closePicker();
    }
    if (!run && this.run && this.selected) {
      this.terminal?.close();
      this.details = false;
    }
    this.run = this.ctx.intelligenceRun = run;
    this.ctx.invalidate();
    if (this.selected && !run && this.picker.hidden && !this.roster.length && !this.feedback) this.openPicker();
    this.followTeam();
    this.ctx.world.setIntelligence?.(run);
    this.render();
  }

  private paintProjects(): void {
    const projects = this.state?.projects ?? [];
    const signature = projects.join('\n');
    if (this.projectSignature === signature && this.project.options.length) return;
    this.projectSignature = signature;
    const value = this.project.value;
    this.project.replaceChildren(selectOption(tr('Choose a project'), ''), ...projects.map(project => selectOption(project, project)));
    if (projects.includes(value)) this.project.value = value;
  }

  private paintRoster(): void {
    const rows = this.run?.members ?? this.roster;
    const leader = this.run ? this.run.members[this.run.leader]?.character.seed : this.leader;
    const active = this.run !== null;
    const fingerprint = JSON.stringify([rows, leader, active]);
    if (fingerprint === this.rosterSignature) return;
    this.rosterSignature = fingerprint;
    const ordered = active ? [...rows].sort((a, b) => Number(b.character.seed === leader) - Number(a.character.seed === leader)) : rows;
    const elements = ordered.map(row => {
      const { character: c, engine, settings } = row;
      const isLead = c.seed === leader;
      return h('article', { class: 'ic-agent-card' + (active && !isLead ? ' ic-agent-card--worker' : ''), attrs: { 'data-character': c.seed } },
        h('div', { class: 'ic-agent-top' }, createAvatar({ ...c, kind: 'main' }, 'sm'),
          h('div', { class: 'ic-agent-meta' }, h('div', { class: 'ic-agent-name-row' },
            h('strong', { class: 'ic-agent-name', text: c.name }),
            isLead ? h('span', { class: 'ic-coord-badge', text: tr('Orchestrator') })
              : active && h('span', { class: 'ui-role ui-role--sub', text: tr('Agent') })),
          h('div', { class: 'ic-agent-engine' }, engineMark(engine),
            settings?.effort && h('span', { text: effortLabel(settings.effort) }))),
          !active && iconButton(ICONS.close, tr('Remove agent'), () => {
            this.roster = this.roster.filter(row => row.character.seed !== c.seed);
            if (isLead) this.leader = undefined;
            this.closePicker();
            this.render();
          }, 'ui-icon-btn--sm')));
    });
    if (!elements.length) elements.push(h('p', { class: 'ic-team-note', text: tr('Draw characters for new sessions. Existing office sessions are not used.') }));
    this.participants.replaceChildren(...elements);
  }

  private paintEvents(): void {
    const id = this.run && `${this.run.id}:${this.run.revision}`;
    if (this.eventSignature === (id ?? '')) return;
    this.eventSignature = id ?? '';
    const append = (el: HTMLElement, rows: IntelligenceEvent[]) => {
      const scroller = el.parentElement;
      const nearEnd = !!scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90;
      el.replaceChildren(...rows.map(event => this.eventRow(event)));
      if (scroller && nearEnd) scroller.scrollTop = scroller.scrollHeight;
    };
    const events = this.run?.events ?? [];
    const team = events.filter(e => e.to !== null && e.from !== null);
    append(this.exchange, team);
    setHidden(this.emptyExchange, team.length !== 0);
  }

  private eventRow(event: IntelligenceEvent): HTMLElement {
    const name = (seat: number | null) => seat === null ? tr('You') : this.run?.members[seat]?.character.name ?? tr('Agent');
    const label = `${event.fromCharacter?.name ?? name(event.from)} → ${name(event.to)}`;
    const text = event.kind === 'error' ? publicError(event.text) : event.text;
    return h('li', { class: 'ic-entry ' + (event.kind === 'error' ? 'ic-entry--failed' : event.from === null ? 'ic-entry--dispatch' : ''),
      attrs: { 'data-message-kind': event.kind } },
      h('header', { class: 'ic-entry-head' }, h('strong', { class: 'ic-entry-who', text: label }),
        h('time', { text: formatClock(event.at) })), h('p', { class: 'ic-entry-body', text }));
  }

  private paintControls(): void {
    const cap = this.state?.capacity ?? MAX_INTELLIGENCE_AGENTS;
    const run = this.run;
    const count = run?.members.length ?? this.roster.length;
    setText(this.count, `${count}/${cap}`);
    setText(this.subtitle, run ? `${run.project} · ${run.members[run.leader]?.character.name ?? ''}` : tr('A table for new sessions'));
    const available = !!this.state?.engines.length && this.allowed();
    setHidden(this.drawButton, !!run || !this.picker.hidden);
    this.drawButton.disabled = !available || this.working || count >= cap;
    this.machine.button.disabled = this.rolling || !available || this.working || this.options.every(o => o.held);
    this.add.disabled = this.rolling || this.working || !this.options.some(o => o.chosen)
      || (this.leader === undefined && this.candidateLeader === undefined);
    setHidden(this.end, !run);
    this.end.disabled = this.working || run?.busy === true;
    setHidden(this.projectField, !!run);
    this.project.disabled = this.working;
    this.prompt.disabled = this.working || !!run?.failed;
    setText(this.send, tr('Delegate to new team'));
    this.send.disabled = !this.canSend();
    const message = this.feedback || (!this.allowed() ? tr('The Intelligence Center is unavailable.')
      : run?.busy ? tr('The team is working.')
      : this.state && !available ? tr('No engine is ready to start a session.')
      : !run && count && this.leader === undefined ? tr('Choose the orchestrator before delegating.') : '');
    setText(this.status, message);
    setHidden(this.status, !message);
  }

  private canSend(): boolean {
    const text = this.prompt.value;
    if (this.working || !this.allowed() || !text.trim() || new TextEncoder().encode(text).length > 3500) return false;
    if (this.run) return false;
    return !!this.project.value && this.leader !== undefined && this.roster.some(o => o.character.seed === this.leader)
      && this.roster.every(o => this.state?.engines.includes(o.engine));
  }

  private openPicker(): void {
    if (this.run || !this.state?.engines.length) return;
    this.picker.hidden = false;
    this.drawButton.setAttribute('aria-expanded', 'true');
    this.spin();
  }

  private closePicker(): void {
    this.machine.clear();
    this.rolling = false;
    for (const option of this.options) option.controls?.abort();
    this.options = [];
    this.reels.replaceChildren();
    this.picker.hidden = true;
    this.drawButton.setAttribute('aria-expanded', 'false');
  }

  private spin(): void {
    if (this.rolling || this.run || !this.state?.engines.length) return;
    const { characters, engines } = this.state;
    const available = new Set(characters.map(c => c.seed));
    const reserved = new Set(this.roster.map(row => row.character.seed));
    const held = this.options.filter(o => o.held && available.has(o.character.seed));
    for (const option of held) reserved.add(option.character.seed);
    const draw = drawIntelligenceCharacters(characters, reserved);
    if (!draw.length && !held.length) {
      this.closePicker();
      this.feedback = tr('No new characters fit at the table.');
      this.render();
      return;
    }
    const next: Reel[] = [];
    const size = Math.min(INTELLIGENCE_DRAW_SIZE, held.length + draw.length);
    for (let i = 0; i < size; i++) {
      const current = this.options[i];
      if (held.includes(current)) next.push(current);
      else if (draw.length) next.push({
        character: draw.shift()!, engine: engines[Math.floor(Math.random() * engines.length)], chosen: true,
      });
    }
    // A reduced pool may move a held seat past the last available position.
    next.push(...held.filter(o => !next.includes(o)));
    for (const option of this.options) if (!held.includes(option)) option.controls?.abort();
    if (!held.some(o => o.character.seed === this.candidateLeader)) this.candidateLeader = undefined;
    this.options = next;
    this.rolling = true;
    this.feedback = '';
    this.reels.inert = true;
    this.reels.dataset.rolling = 'true';
    this.reels.replaceChildren(...next.map(o => o.card ??= this.reel(o)));
    this.machine.spin(next.map(o => o.character), next.map(o => !!o.held), characters, () => {
      this.rolling = false;
      this.reels.inert = false;
      this.reels.dataset.rolling = 'false';
      this.paintCandidateLeader();
      this.ctx.announce(tr('Draw complete. Choose engines and an orchestrator.'));
    });
    next.forEach((o, i) => this.machine.mark(i, !!o.held));
    this.paintControls();
  }

  private reel(option: Reel): HTMLElement {
    const c = option.character;
    const token = 'ic-choice-' + c.seed;
    const engine = h('select', { attrs: { id: token + '-engine', 'aria-label': tr('Engine') } },
      ...(this.state?.engines ?? []).map(engine => selectOption(PROVIDER_NAME[engine], engine)));
    engine.value = option.engine;
    const controller = new AbortController();
    option.controls = controller;
    const controls = new ChatModelControls(token, key => this.demo ? Promise.resolve(this.demo.models(option.engine))
      : key.startsWith('claude:') ? this.workspace.retry().then(() => ({ models: this.workspace.data?.claudeModels ?? [] }))
      : key.startsWith('antigravity:') ? this.workspace.antigravityModels()
      : this.project.value ? this.workspace.effort(this.project.value) : Promise.resolve(undefined), {
      mode: 'launch', signal: controller.signal,
    });
    option.model = controls;
    const sync = () => controls.syncKey(option.engine, this.key(option));
    sync();
    engine.addEventListener('change', () => { option.engine = engine.value as Reel['engine']; sync(); });
    const chosen = h('input', { type: 'checkbox', attrs: { checked: true, id: token } });
    const leader = h('button', { type: 'button', class: 'cp-quiet-button ic-make-leader', text: tr('Make orchestrator'),
      attrs: { 'aria-pressed': 'false' },
      on: { click: () => {
        this.candidateLeader = c.seed;
        option.chosen = chosen.checked = true;
        this.paintCandidateLeader();
      } } });
    chosen.addEventListener('change', () => {
      option.chosen = chosen.checked;
      if (!option.chosen && this.candidateLeader === c.seed) this.candidateLeader = undefined;
      this.paintCandidateLeader();
    });
    return h('article', { class: 'ic-reel', attrs: { 'data-seed': c.seed } }, h('div', { class: 'ic-reel-face' },
        createAvatar({ ...c, kind: 'main' }, 'sm'), h('strong', { text: c.name })), engine, controls.el,
      h('label', { class: 'ic-reel-choose', attrs: { for: token } }, chosen, tr('Include')), leader);
  }

  private key(option: Reel): string {
    return `${option.engine}:${this.project.value}:${option.character.seed}`;
  }

  private paintCandidateLeader(): void {
    for (const reel of this.reels.querySelectorAll<HTMLElement>('[data-seed]')) {
      const button = reel.querySelector<HTMLButtonElement>('.ic-make-leader')!;
      const lead = Number(reel.dataset.seed) === this.candidateLeader;
      button.setAttribute('aria-pressed', String(lead));
      setText(button, lead ? tr('Orchestrator') : tr('Make orchestrator'));
    }
    this.paintControls();
  }

  private addAgents(): void {
    if (this.rolling || this.run) return;
    const chosen = this.options.filter(option => option.chosen);
    if (!chosen.length || chosen.length + this.roster.length > MAX_INTELLIGENCE_AGENTS
      || this.leader === undefined && !chosen.some(o => o.character.seed === this.candidateLeader)) return;
    const valid = new Set(this.state?.characters.map(c => c.seed));
    if (chosen.some(option => !valid.has(option.character.seed))) {
      this.feedback = tr('A selected character is already in the office. Draw a replacement.');
      this.closePicker();
      this.render();
      return;
    }
    this.roster.push(...chosen.map(o => ({ character: o.character, engine: o.engine, settings: o.model?.selection(this.key(o)) })));
    if (chosen.some(o => o.character.seed === this.candidateLeader)) this.leader = this.candidateLeader;
    this.closePicker();
    this.render();
  }

  private async submit(): Promise<void> {
    if (!this.canSend()) return;
    const text = this.prompt.value.trim();
    const seeds = this.roster.map(o => ({ seed: o.character.seed, engine: o.engine, settings: o.settings }));
    const body = { text, project: this.project.value, leader: this.leader, seats: seeds, workTransferTokens: this.ctx.prefs.workTransferTokens };
    const fingerprint = JSON.stringify(body);
    const requestId = this.unresolved?.fingerprint === fingerprint ? this.unresolved.key : crypto.randomUUID();
    this.unresolved = { key: requestId, fingerprint };
    this.working = true;
    this.feedback = '';
    this.generation++;
    this.render();
    try {
      const run = this.demo
        ? this.demo.submit(this.project.value, this.roster, this.leader, text)
        : await request<IntelligenceRun>('', 'POST', { ...body, requestId });
      this.unresolved = undefined;
      this.prompt.value = '';
      this.acceptRun(run);
    } catch (cause) {
      this.feedback = failure(cause);
      if (cause instanceof TableRequestError && cause.status < 500) this.unresolved = undefined;
    } finally {
      this.working = false;
      await this.refresh();
      this.render();
    }
  }

  private async release(): Promise<void> {
    if (!this.run || this.working || this.run.busy) return;
    this.working = true;
    this.generation++;
    this.paintControls();
    try {
      if (this.demo) this.demo.clear();
      else await request('/' + encodeURIComponent(this.run.id), 'DELETE');
      this.acceptRun(null);
    } catch (cause) { this.feedback = failure(cause); }
    finally { this.working = false; await this.refresh(); this.render(); }
  }
}

function publicError(message: string): string {
  switch (message) {
    case 'The leader did not return valid assignments. No worker was started for this turn.':
      return tr('The leader did not return valid assignments. No worker was started for this turn.');
    case 'The engine did not confirm a response in time.':
      return tr('The engine did not confirm a response in time.');
    default: return tr('The engine could not confirm the session or message.');
  }
}
