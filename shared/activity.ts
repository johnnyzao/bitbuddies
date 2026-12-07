import type { ActivityKind, AskQuestion } from './types';
import { tr } from './i18n';
import {
  basename,
  CAPTION_WIDTH,
  caption,
  DETAIL_WIDTH,
  domainOf,
  field,
  record,
  safeLabel,
  type ActivityDescription,
} from './activity-caption';
import { describeCommand } from './activity-command';

export { type ActivityDescription, basename, truncate } from './activity-caption';
export { describeCommand, looksPortuguese } from './activity-command';
export { maskSecrets } from './activity-redaction';
export { shellWords, splitShell } from './activity-shell';

function* indexed(value: unknown, limit: number): Generator<[number, Record<string, unknown>]> {
  if (!Array.isArray(value)) return;
  for (let i = 0; i < Math.min(limit, value.length); i++) {
    const item = value[i];
    if (item !== null && typeof item === 'object') yield [i, item];
  }
}

function questionCard(input: Record<string, unknown>): ActivityDescription {
  const sources = input.questions;
  const first = Array.isArray(sources) ? record(sources[0]) : {};
  const view = caption('ask', '❓', tr("Asking you a question"), field(first.question));
  const questions: AskQuestion[] = [];
  for (const [index, rawQuestion] of indexed(sources, 4)) {
    const question = safeLabel(rawQuestion.question, 300);
    if (!question) continue;
    const entry: AskQuestion = { index, question, options: [] };
    const header = safeLabel(rawQuestion.header, 30);
    if (header) entry.header = header;
    if (rawQuestion.multiSelect === true) entry.multiSelect = true;
    for (const [index, option] of indexed(rawQuestion.options, 6)) {
      const label = safeLabel(option.label, 80);
      if (!label) continue;
      const description = safeLabel(option.description, 200);
      entry.options.push(description ? { index, label, description } : { index, label });
    }
    questions.push(entry);
  }
  if (questions.length) view.questions = questions;
  return view;
}

const identifierTitle = (id: string): string => id.replace(/([a-z])([A-Z])/g, '$1 $2')
  .split(/[_\s-]+/).filter(Boolean).join(' ').toLowerCase();

const browserGroups: ReadonlyArray<[RegExp, string, () => string]> = [
  [/screenshot/, '📸', () => tr("Taking a screenshot of the page")],
  [/click/, '🖱️', () => tr("Clicking on the page")],
  [/type|fill|form/, '⌨️', () => tr("Filling out a form")],
  [/snapshot|read|get_page|find/, '🧭', () => tr("Reading the page")],
];
const integrationBadges: ReadonlyArray<[RegExp, string, (s: string, t: string) => string]> = [
  [/github/i, '🐙', (_, title) => 'GitHub: ' + title],
  [/mail/i, '✉️', (_, title) => 'E-mail: ' + title],
  [/drive|docs|notion|confluence/i, '📄', (server, title) => server + ': ' + title],
  [/sql|postgres|mysql|mongo|elastic|redis|db/i, '🗄️', (server, title) => tr("Database ({0}): {1}", [server, title])],
];

function integrationCaption(path: string, input: Fields): ActivityDescription {
  const separator = path.indexOf('__', 5);
  const namespace = (separator < 0 ? path.slice(5) : path.slice(5, separator)).replace(/^claude_ai_/, '');
  const action = separator < 0 ? '' : path.slice(separator + 2);
  const title = identifierTitle(action);
  if (/browser|chrome|playwright|puppeteer/i.test(namespace)) {
    if (action.includes('navigate')) {
      const url = field(input.url);
      return caption('browser', '🧭', url ? tr("Opening {0}", [domainOf(url)]) : tr("Browsing in the browser"), url);
    }
    const group = browserGroups.find(([match]) => match.test(action));
    return group ? caption('browser', group[1], group[2]()) : caption('browser', '🧭', tr("Browser: {0}", [title]));
  }
  const group = integrationBadges.find(([match]) => match.test(namespace));
  return group ? caption('mcp', group[1], group[2](namespace, title)) : caption('mcp', '🔌', namespace + ': ' + title);
}

type Fields = Record<string, unknown>;
type Reader = (input: Fields) => ActivityDescription;
type Text = () => string;
const simple = (kind: ActivityKind, icon: string, text: Text): Reader => () => caption(kind, icon, text());

function pathCaption(input: Fields, operation: string): ActivityDescription {
  const path = field(input.file_path) || field(input.notebook_path) || field(input.path);
  const name = basename(path);
  if (operation === 'Read') {
    const image = /\.(?:png|jpe?g|gif|webp|svg|bmp|ico|heic)$/i.test(path);
    const icon = image ? '🖼️' : /\.pdf$/i.test(path) ? '📕' : '📖';
    const title = !path ? tr("Reading a file") : image ? tr("Looking at {0}", [name]) : tr("Reading {0}", [name]);
    return caption('read', icon, title, path);
  }
  switch (operation) {
    case 'LS': return caption('read', '📂', tr("Listing {0}", [name || tr("folder")]), path);
    case 'NotebookEdit': return caption('edit', '📓', tr("Editing notebook {0}", [name]), path);
    case 'Write': return caption('write', '📝', path ? tr("Writing {0}", [name]) : tr("Writing a file"), path);
    default: return caption('edit', '✏️', path ? tr("Editing {0}", [name]) : tr("Editing a file"), path);
  }
}

const delimiters = ['Read', 'Edit', 'MultiEdit', 'Write', 'LS', 'NotebookEdit'] as const;
const tools = new Map<string, Reader>(delimiters.map(name => [name, input => pathCaption(input, name)]));
const Search = {
  files: (query: string) => tr("Looking for {0}", [safeLabel(query || tr("files"), 30)]),
  code: (query: string) => query ? tr("Searching for “{0}”", [safeLabel(query, 26)]) : tr("Searching the code"),
  web: (query: string) => query ? tr("Searching the web for “{0}”", [safeLabel(query, 28)]) : tr("Searching the web"),
};

const dynamicTools: ReadonlyArray<readonly [string, Reader]> = [
  ['Glob', input => caption('search', '🔎', Search.files(field(input.pattern)), field(input.pattern))],
  ['Grep', input => caption('search', '🔎', Search.code(field(input.pattern)), field(input.pattern))],
  ['WebSearch', input => caption('web', '🌐', Search.web(field(input.query)), field(input.query))],
  ['WebFetch', input => {
    const url = field(input.url);
    return caption('web', '🌐', url ? tr("Reading {0}", [domainOf(url)]) : tr("Reading a page"), url);
  }],
  ['Bash', input => describeCommand(field(input.command), field(input.description))],
  ['Monitor', input => caption('run', '📟', tr("Monitoring a process"), field(input.description) || field(input.command))],
  ['TodoWrite', input => {
    const items = Array.isArray(input.todos) ? input.todos.filter(item => item && typeof item === 'object') : [];
    const completed = items.filter(item => item.status === 'completed').length;
    return caption('plan', '🗒️', tr("Updating the task list"), items.length ? tr("{0}/{1} done", [completed, items.length]) : undefined);
  }],
  ['TaskCreate', input => caption('plan', '🗒️', tr("New task: {0}", [field(input.subject) || tr("untitled")]), field(input.description))],
  ['TaskUpdate', input => {
    const id = field(input.taskId);
    switch (input.status) {
      case 'completed': return caption('plan', '✅', tr("Completed task #{0}", [id]));
      case 'in_progress': return caption('plan', '🗒️', tr("Started task #{0}", [id]));
      default: return caption('plan', '🗒️', tr("Updating task #{0}", [id]));
    }
  }],
  ['Agent Task', input => {
    const topic = field(input.description);
    const details = [field(input.subagent_type), field(input.prompt)].filter(Boolean);
    return caption('delegate', '👥', topic ? tr("Delegating: {0}", [topic]) : tr("Calling a subagent"), details.join(' — '));
  }],
  ['SendMessage', input => caption('communicate', '💬', tr("Message to {0}", [field(input.to) || tr("another agent")]), field(input.message))],
  ['AskUserQuestion', questionCard],
  ['Skill', input => caption('skill', '🧩', tr("Using the {0} skill", [field(input.skill) || field(input.command)]))],
  ['SlashCommand', input => caption('skill', '⌨️', tr("Executing {0}", [field(input.command)]))],
];

const fixedTools: ReadonlyArray<readonly [string, Reader]> = [
  ['BashOutput TaskOutput', simple('run', '📟', () => tr("Checking terminal output"))],
  ['KillShell KillBash TaskStop', simple('run', '🛑', () => tr("Stopping a process"))],
  ['TaskList TaskGet', simple('plan', '🗒️', () => tr("Reviewing tasks"))],
  ['EnterPlanMode', simple('plan', '🧭', () => tr("Entering plan mode"))],
  ['ExitPlanMode', simple('plan', '🧭', () => tr("Presenting the plan"))],
  ['CronCreate CronDelete CronList ScheduleWakeup RemoteTrigger', simple('plan', '⏰', () => tr("Scheduling a task"))],
  ['EnterWorktree ExitWorktree', simple('git', '🌿', () => tr("Switching worktrees"))],
  ['Workflow', simple('delegate', '🕸️', () => tr("Orchestrating a workflow"))],
  ['ListAgents', simple('communicate', '👥', () => tr("Checking on the team"))],
  ['StructuredOutput', simple('communicate', '📤', () => tr("Delivering the result"))],
  ['PushNotification SendUserFile', simple('communicate', '📣', () => tr("Sending you something"))],
  ['ToolSearch', simple('other', '🧰', () => tr("Looking for tools"))],
  ['ListMcpResourcesTool ReadMcpResourceTool', simple('mcp', '🔌', () => tr("Reading MCP resources"))],
  ['Artifact', simple('other', '🖼️', () => tr("Publishing a page"))],
  ['ArtifactData ArtifactComments', simple('other', '🖼️', () => tr("Updating a published page"))],
];
for (const [names, reader] of [...dynamicTools, ...fixedTools]) {
  for (const name of names.split(' ')) tools.set(name, reader);
}

export function describeTool(name: string, input: unknown): ActivityDescription {
  const handler = tools.get(name);
  if (handler) return handler(record(input));
  return name.startsWith('mcp__') ? integrationCaption(name, record(input)) : caption('other', '🛠️', tr("Using {0}", [name]));
}

export function describePrompt(text: string): ActivityDescription {
  return caption('prompt', '📨', tr("On the board now: “{0}”", [safeLabel(text, 30)]), text);
}

export function formatDuration(ms: number): string {
  const rounded = Math.round(ms / 1000);
  if (rounded < 60) return rounded + 's';
  const unit = rounded >= 3600 ? 3600 : 60;
  const main = Math.floor(rounded / unit);
  const remainder = Math.floor((rounded % unit) / (unit === 3600 ? 60 : 1));
  return [main + (unit === 3600 ? 'h' : 'min'), remainder ? remainder + (unit === 3600 ? 'min' : 's') : ''].filter(Boolean).join(' ');
}

export const SHELL_DONE_TOOL = 'ShellDone';
export const SHELL_WAIT_TOOL = 'ShellWait';
export type ShellOutcome = 'ok' | 'failed' | 'killed';
export type MarkedDescription = ActivityDescription & { tool: string; error?: boolean };

export function describeShellJob(name: string, rawInput: unknown): { label: string; command?: string; kind: 'shell' | 'monitor' } {
  const input = record(rawInput);
  const address = field(record(input.ws).url).trim();
  const command = field(input.command).trim() || address;
  const supplied = field(input.description).trim();
  const monitor = name === 'Monitor';
  const fallback = () => monitor
    ? address ? tr("Listening to {0}", [domainOf(address)]) : tr("Monitoring a process")
    : command ? describeCommand(command).text : tr("Terminal command");
  return {
    kind: monitor ? 'monitor' : 'shell',
    label: safeLabel(supplied || fallback(), CAPTION_WIDTH),
    ...(command && { command: safeLabel(command, DETAIL_WIDTH) }),
  };
}

function shellEvent(marker: string, icon: string, prefix: string, label?: string, detail?: string, time?: number, error?: boolean): MarkedDescription {
  const tail = time !== undefined && time >= 1000 ? ' (' + formatDuration(time) + ')' : '';
  const shown = safeLabel(label, Math.max(8, CAPTION_WIDTH - prefix.length - tail.length));
  const text = (shown ? prefix + shown : prefix.trimEnd().replace(/:$/, '')) + tail;
  const kind = marker === SHELL_DONE_TOOL ? 'run' : 'wait';
  return { ...caption(kind, icon, text, detail), tool: marker, ...(error && { error }) };
}

const completion = {
  failed: { icon: '❌', prefix: () => tr("Shell failed: ") },
  killed: { icon: '🛑', prefix: () => tr("Shell interrupted: ") },
  ok: { icon: '✅', prefix: () => tr("Shell finished: ") },
} as const;

export const SPECIAL = {
  think: () => caption('think', '💭', tr("Thinking…")),
  respond: (text?: string) => caption('respond', '💬', tr("Writing the reply"), text),
  turnDone: (ms?: number) => caption('done', '✅', ms ? tr("Done in {0}", [formatDuration(ms)]) : tr("Finished")),
  error: (tool?: string, detail?: string) => caption('error', '⚠️', tool ? tr("Error in {0}", [tool]) : tr("Something went wrong"), detail),
  interrupted: () => caption('wait', '✋', tr("Interrupted by you")),
  compact: () => caption('compact', '🧹', tr("Tidying up memory (compacting)")),
  waiting: (reason?: string) => caption('wait', '✋', reason ? tr("Needs you: {0}", [reason]) : tr("Needs you")),
  backgroundResult: (summary?: string) => caption('other', '📬', tr("Got a background result"), summary),
  apiRetry: () => caption('wait', '🔁', tr("API hiccup, retrying")),
  rejected: (tool?: string) => caption('wait', '🚫', tool ? tr("You denied: {0}", [tool]) : tr("You denied the action")),
  cleared: () => caption('compact', '🧽', tr("The session opened a fresh conversation with /clear.")),
  supervising: () => caption('delegate', '👥', tr("Keeping an eye on subagents")),
  answered: (question?: string) => caption('ask', '💬', tr("Got your answer"), question),
  waitingShell: (label?: string, count = 1, detail?: string) =>
    shellEvent(SHELL_WAIT_TOOL, '⏳', count === 1 ? tr("Waiting on shell: ") : tr("Waiting on {0} shells: ", [count]), label, detail),
  shellDone: (label: string | undefined, outcome: ShellOutcome, ms?: number, detail?: string) => {
    const view = completion[outcome];
    return shellEvent(SHELL_DONE_TOOL, view.icon, view.prefix(), label, detail, outcome === 'ok' ? ms : undefined, outcome !== 'ok');
  },
} as const;

const terminalReasons = new Map<string, Text>([
  ['', () => tr("answer in the terminal")],
  ['input needed', () => tr("answer a question")],
  ['answer a question', () => tr("answer a question")],
  ['reply in the terminal', () => tr("answer in the terminal")],
  ['approve a command', () => tr("approve a command")],
  ['worker request', () => tr("approve a worker's request")],
  ['sandbox request', () => tr("approve sandbox access")],
  ['dialog open', () => tr("close an open dialog")],
]);

export function describeWaitingFor(raw: string | undefined): string {
  const display = raw ?? '';
  const key = display.toLowerCase();
  const caption = terminalReasons.get(key);
  if (caption) return caption();
  if (/permission|approve|allow/.test(key)) return tr("approve a permission");
  return key.includes('trust') ? tr("trust this folder") : safeLabel(display, 40);
}
