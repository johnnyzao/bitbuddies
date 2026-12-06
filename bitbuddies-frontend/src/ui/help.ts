import { paintAgentPresence } from './agent-presence';
// Help ("?"): Status legend and icons, controls, what the office shows, accounts and usage, and Codex.
import type { AgentStatus } from '../../../shared/types';
import type { HelpSection } from './context';
import { h, iconButton } from './dom';
import { ICONS } from './icons';
import { SHELL_STAGES, STATUS_LABEL } from './model';
import { attachScrollbar } from './component-motion';
import { PopupShell } from './popup-shell';
import { guideLegend, HelpAnchor } from './help-guide';
import { CODEX_LIVE_HINT } from './provider';
import { coinIcon } from './coin';
import { createUsageSetup, richText } from './usage';
import { createAccountChip, updateAccountChip } from './widgets';
import { tr } from '../../../shared/i18n';
import accountPalette from '../../../shared/bitbuddies-account-palette.json';

const STATUS_HELP: [AgentStatus, string][] = [
  ['working', tr("Typing at a desk means a request is in progress.")],
  ['waiting', tr("A raised hand means the session needs a decision before it can continue.")],
  ['shell', tr("The hourglass marks a command that still has work to do.")],
  ['idle', tr("The last request is complete and the agent is free to move around.")],
  ['done', tr("The subagent has delivered its work and is about to leave.")],
  ['offline', tr("A closed session no longer has a desk in the live office.")],
];

const ICON_HELP: [string, string][] = [
  ['📨', tr("Got a request")],
  ['💭', tr("Thinking")],
  ['📖', tr("Reading a file")],
  ['🔎', tr("Searching the code")],
  ['✏️', tr("Editing")],
  ['📝', tr("Writing a file")],
  ['💻', tr("Terminal command")],
  ['⏳', tr("Waiting on a shell")],
  ['🧪', tr("Running tests")],
  ['🌐', tr("Searching the web")],
  ['🗒️', tr("Organizing tasks")],
  ['👥', tr("Calling subagents")],
  ['✋', tr("Needs you")],
  ['✅', tr("Finished")],
  ['❌', tr("Shell failed")],
  ['🛑', tr("Shell interrupted")],
  ['⚠️', tr("Something went wrong")],
];

/** Wheels of social life (who is for nothing joins colleagues). */
const SOCIAL_HELP: [string, string][] = [
  ['📺', tr("The lounge screen rotates through football, drama and cartoons. Agents can grab popcorn while they watch.")],
  ['🎮', tr("The console and arcade cabinets let agents play a round while others watch.")],
  ['🏓', tr("Watch the scoreboard at the ping-pong table. The first player to five points wins.")],
  ['☕', tr("The kitchen is a meeting spot for a cup of coffee and a conversation between tasks.")],
  ['✊', tr("A wager can turn a game of rock-paper-scissors into a transfer between wallets.")],
  ['💄', tr("The washroom mirror shows agents getting ready before they return to their desks.")],
];

/** GitHub events seen live in sessions (gh, git push, MCP GitHub ). */
const GITHUB_HELP: [string, string][] = [
  ['🎉', tr("A newly opened or merged PR, a release, or recovery after a failed check can trigger a celebration in the project room.")],
  ['🚨', tr("A failed CI check puts the room on alert. A later successful check in the room clears the alert. The warning also expires.")],
  ['🚀', tr("A successful push is reported in the notice and activity feed without triggering a room effect.")],
];

/** The Codex in the office: which changes in relation to Claude Code (`assim` threads have become code). */
const CODEX_HELP: string[] = [
  tr("The project folder decides which room a Codex session belongs to. Other agents in that folder share the room."),
  tr("Look for a colored outline on the account badge and a CODEX label on the agent card."),
  tr("{0} Before you enable hooks, the session history is the source of Codex activity.", [CODEX_LIVE_HINT]),
  tr("Review the action before choosing Approve or Deny. If the office response window expires, continue in Codex. A denial asks for a reason."),
  tr("A message waits in the session queue until Codex is ready for its next prompt. With Docker, use the host bridge for delivery. If it is not running, start it with `npm run codex:bridge` in the project folder."),
  tr("Reply to questions in the Codex session itself."),
  tr("The Codex account card reads usage reported during sessions. Check the reading time before treating it as current. A missing quota is not a measured zero."),
  tr("My day can show Codex token counts, even when no cost was reported."),
];

/** The end of the wait (the server marks with a ✅ or ❌ activity ). */
const SHELL_END_HELP: [string, string][] = [
  ['🎉', tr("A successful command can end with a star and a short celebration at the desk.")],
  ['🌧️', tr("A rain cloud marks an error or interruption.")],
];

const INTRO =
  tr("The office maps a project folder to a room and each active session to a character. ") +
  tr("Subagents join the room of the session that called them and leave after handing back their work. ") +
  tr("When the last session leaves, the room no longer occupies a slot in the live floor plan.");

const SHORTCUTS: [string[], string][] = [
  [['/'], tr("Jump to office search")],
  [['F'], tr("Follow the selected agent")],
  [['T'], tr("Toggle the selected session's terminal")],
  [['Ctrl+F'], tr("Search a focused terminal. On Mac use ⌘F. Enter and Shift+Enter move through matches.")],
  [['L'], tr("Toggle replay for the day")],
  [['P', 'Alt+J'], tr("Focus the next request you can answer here")],
  [['M'], tr("Bring up the time and usage journal")],
  [['O', '0'], tr("Building overview")],
  [['Esc'], tr("Step back from search to terminal, then from details to the office")],
  [['['], tr("Toggle the project list")],
  [[']'], tr("Toggle the event feed")],
  [['?'], tr("Open this help")],
  [['←', '↑', '→', '↓'], tr("Pan across the floor plan (W A S D also work)")],
  [['+', '−'], tr("Zoom in and out")],
];

function keys(list: string[]): HTMLElement {
  return h('span', { class: 'ui-keys' }, ...list.map((k) => h('kbd', { class: 'ui-kbd', text: k })));
}

export class HelpDialog {
  private readonly shell: PopupShell;
  readonly el: HTMLDialogElement;
  private readonly sections = new Map<HelpSection, HTMLElement>();
  private readonly anchor = new HelpAnchor();

  constructor(visit = false, signal?: AbortSignal) {
    const close = iconButton(ICONS.close, tr("Close help"), () => this.shell.close(), 'ui-icon-btn--sm');
    const statusList = h('ul', { class: 'ui-legend' });
    for (const [status, description] of STATUS_HELP) {
      const dot = h('span', { class: 'ui-status-dot', attrs: { 'aria-hidden': 'true' } });
      paintAgentPresence(dot, status);
      statusList.append(h('li', {}, dot, h('strong', { text: STATUS_LABEL[status] }), h('span', { text: description })));
    }
    const iconList = guideLegend('ui-icon-legend', ICON_HELP);
    const available = visit ? SHORTCUTS.filter(([keys]) => !['T', 'Ctrl+F', 'L', 'P', 'M', 'Esc'].includes(keys[0])) : SHORTCUTS;
    const entries: [string[], string][] = visit
      ? [...available, [['C'], tr("Center on my avatar (C)")], [['Esc'], tr("Return to street")]] : available;
    const shortcuts = h('dl', { class: 'ui-shortcuts' }, ...entries.flatMap(([k, text]) => [h('dt', {}, keys(k)), h('dd', { text })]));

    const body = h(
      'div',
      { class: 'ui-dialog__body', attrs: { id: 'ui-help-body' } },
      h('section', { class: 'ui-help__intro' }, h('p', { text: INTRO })),
      h('section', {}, h('h3', { text: 'Status' }), statusList),
      h('section', {}, h('h3', { text: tr("Activities") }), iconList),
      visit ? null : this.shellSection(),
      visit ? null : this.socialSection(),
      visit ? null : this.githubSection(),
      h(
        'section',
        {},
        h('h3', { text: tr("Controls") }),
        h(
          'ul',
          { class: 'ui-help__list' },
          h('li', { text: tr("Drag an empty part of the floor plan to pan. Scroll or pinch to change the zoom.") }),
          h('li', { text: tr("Select a character or room to open its card. A double click brings the camera closer.") }),
          h('li', { text: tr("Point at a character for a quick look at its current activity.") }),
          ...(visit ? [] : [h('li', {
            text: tr("From an agent card, open its terminal to read the current session. Terminal access depends on how this BitBuddies instance is configured."),
          }),
          h('li', {
            text: tr("Use the message composer on the agent card or in the terminal. Claude delivery requires the BitBuddies messages plugin, available through npm run mod:install. Press Enter to send or Shift+Enter for a line break."),
          }),
          h('li', {
            text: tr("Search and filter the conversation inside the terminal. You can copy individual entries or use the clock in the top bar to find recent sessions, including sessions that have ended."),
          }),
          h('li', {
            text: tr("To handle Claude permissions from the office, install the BitBuddies permissions plugin with npm run mod:install. Open the request from the agent card to review the action. If you also answer in Claude, the first answer received takes effect."),
          })]),
        ),
        shortcuts,
      ),
      visit ? null : this.usageSection(),
      visit ? null : this.codexSection(),
    );
    const scroll = attachScrollbar(body, tr("Guide to your BitBuddies office"), signal);
    this.el = h(
      'dialog',
      { class: 'ui-dialog ui-help', attrs: { id: 'ui-help', 'aria-labelledby': 'ui-help-title' } },
      h('div', { class: 'ui-dialog__head' }, h('h2', { text: tr("Guide to your BitBuddies office"), attrs: { id: 'ui-help-title' } }), close),
      scroll.el,
    );
    this.shell = new PopupShell(this.el, () => this.shell.close());
    this.el.addEventListener('close', () => this.anchor.clear());
    signal?.addEventListener('abort', () => this.shell.close(true), { once: true });
  }

  open(section?: HelpSection): void {
    this.shell.show();
    this.anchor.show(this.el, section ? this.sections.get(section) : undefined);
  }

  private shellSection(): HTMLElement {
    return h(
      'section',
      { class: 'ui-help__shell' },
      h('h3', { text: tr("Waiting on shell") }),
      h('p', {
        class: 'ui-help__lead',
        text:
          tr("An agent can finish its turn while a command is still running. In that case, the agent stays at the desk. ") +
          tr("The hourglass and the monitor show the wait. Look at the bubble to see the command and how long it has been running."),
      }),
      guideLegend('ui-shell-legend', [...SHELL_STAGES.map(s => [s.emoji, s.help] as const), ...SHELL_END_HELP]),
    );
  }

  private socialSection(): HTMLElement {
    return h(
      'section',
      { class: 'ui-help__shell' },
      h('h3', { text: tr("Social life") }),
      h('p', {
        class: 'ui-help__lead',
        text:
          tr("Agents sometimes take a break together while idle or waiting on a command. ") +
          tr("Personalities and relationships influence where agents meet and what they do there. ") +
          tr("Open the agent card for personality and coin activity. The office feed records games and wagers."),
      }),
      guideLegend('ui-shell-legend', [...SOCIAL_HELP,
        [coinIcon(16), tr("Agents start with a wallet balance and earn more by completing tasks, fulfilling requests and delivering subagent work.")],
      ]),
    );
  }

  private githubSection(): HTMLElement {
    return h(
      'section',
      { class: 'ui-help__shell' },
      h('h3', { text: tr("GitHub in the office") }),
      h('p', {
        class: 'ui-help__lead',
        text:
          tr("A confirmed GitHub result can appear in the feed and change the mood of the project room. ") +
          tr("This applies to activity observed live. Earlier results stay in the session history without triggering office effects."),
      }),
      guideLegend('ui-shell-legend', GITHUB_HELP),
    );
  }

  private usageSection(): HTMLElement {
    const el = h(
      'section',
      { class: 'ui-help__usage', attrs: { 'aria-labelledby': 'ui-help-usage' } },
      h('h3', { text: tr("Accounts and usage"), tabIndex: -1, attrs: { id: 'ui-help-usage' } }),
      h(
        'ul',
        { class: 'ui-help__list' },
        h('li', { text: tr("The letter and color on an agent badge identify its account. Each configured profile can use a separate configuration folder.") }),
        h('li', {}, accountSample('C', accountPalette.pine), tr(" Claude Code account · "), accountSample('X', accountPalette.slate, true), tr(" Codex is shown with an outline and may carry its provider label.")),
        h('li', {
          text: tr("Open a provider in the top bar to check its usage windows and reset times."),
        }),
        h('li', { text: tr("The account details show the last reading. A dash means there is no value for the current window.") }),
      ),
      h('p', { class: 'ui-help__lead', text: tr("If the account has no reading yet, try the setup options below.") }),
      createUsageSetup(),
      h(
        'p',
        { class: 'ui-help__lead' },
        ...richText(
          tr("Antigravity CLI (`agy`): BitBuddies configures the status line automatically on host startup. If `agy` was already open, restart it or run `/statusline on` once, then `/usage` for an immediate reading."),
        ),
      ),
    );
    this.sections.set('usage', el);
    return el;
  }

  /** The Codex in the office (the "How it Works" card usage of a Codex account opens here). */
  private codexSection(): HTMLElement {
    const heading = h('h3', { text: 'Codex', tabIndex: -1, attrs: { id: 'ui-help-codex' } });
    const instructions = h('ul', { class: 'ui-help__list' });
    for (const line of CODEX_HELP) {
      const row = h('li');
      row.replaceChildren(...richText(line));
      instructions.append(row);
    }
    const section = h('section', { class: 'ui-help__usage' }, heading, instructions);
    section.setAttribute('aria-labelledby', heading.id);
    this.sections.set('codex', section);
    return section;
  }

  get isOpen(): boolean {
    return this.el.open;
  }
}

/** An example account chip (legend). */
function accountSample(short: string, color: string, codex = false): HTMLElement {
  const chip = createAccountChip('sm');
  updateAccountChip(chip, { id: short, short, name: codex ? 'Codex' : tr("Account {0}", [short]), color, configDir: '', sessions: 0, usageStatus: 'disabled', ...(codex ? { provider: 'codex' as const } : {}) });
  chip.setAttribute('aria-hidden', 'true');
  return chip;
}
