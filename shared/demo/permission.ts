import type { PermissionRequestInfo } from '../types';
import { describeTool } from '../activity';
import { tr } from '../i18n';

export interface DemoPermissionSource {
  files: readonly string[];
  commands: readonly string[];
}
export type DemoPermissionKind = 'permission' | 'question';

export const DEMO_PERMISSION_MS = 300_000;
export const DEMO_CODEX_PERMISSION_MS = 25_000;
const select = <T>(items: readonly T[], random: () => number) => items[Math.floor(random() * items.length)];

const sampleChanges = [
  ['- const drawer = panels[0];', '+ const drawer = panels.find(panel => panel.active);'],
  ['- const iconSize = 12;', '+ const iconSize = 16;', '+ const iconPadding = 2;'],
  ['- queue.push(message);', '+ if (!queue.some(item => item.id === message.id)) queue.push(message);'],
];

function questionnaire(index: number) {
  if (index === 0) return [
    { header: 'Cache', question: tr("Pick where the sign-in flow should keep its session data."),
      options: [{ label: 'Redis' }, { label: 'PostgreSQL' }, { label: tr("Memory") }] },
    { header: tr("Tests"), question: tr("Pick the checks to include before this change is committed."), multiSelect: true,
      options: [{ label: tr("Unit") }, { label: tr("Integration") }, { label: 'E2E' }] },
  ];
  return [
    { header: tr("Network error"), question: tr("What should the checkout show when it loses its connection?"),
      options: [{ label: tr("Try again") }, { label: tr("Notify the customer") }, { label: tr("Save and send later") }] },
    { header: tr("Screens"), question: tr("Select the screens you want this change to cover."), multiSelect: true,
      options: [{ label: tr("Cart") }, { label: tr("Payment") }, { label: tr("Order confirmation") }] },
  ];
}

type Draft = Omit<PermissionRequestInfo, 'id' | 'provider' | 'createdAt' | 'expiresAt'>;
type InputKind = NonNullable<PermissionRequestInfo['inputKind']>;

function toolRequest(tool: string, label: string, args: Record<string, unknown>, input: string, inputKind: InputKind): Draft {
  const view = describeTool(tool, args);
  return { tool, title: tool + '(' + label + ')', text: view.text, icon: view.icon, input, inputKind,
    ...(view.questions === undefined ? {} : { questions: view.questions }) };
}

function question(random: () => number): Draft {
  const questions = questionnaire(Number(random() >= 0.5));
  const formatted = questions.map(item => item.question + '\n' + item.options.map(o => '  - ' + o.label).join('\n'));
  return toolRequest('AskUserQuestion', questions[0].question, { questions }, formatted.join('\n\n'), 'text');
}

function edit(file: string, patch: readonly string[], codex: boolean): Draft {
  const request = toolRequest('Edit', file, { file_path: file }, patch.join('\n'), 'diff');
  if (codex) {
    request.tool = 'apply_patch';
    request.title = 'apply_patch(' + file + ')';
    request.input = demoPatchText(file, patch);
  }
  return request;
}

function bash(command: string, allowRule: boolean): Draft {
  const draft = toolRequest('Bash', command, { command }, command, 'command');
  if (allowRule) {
    const prefix = command.match(/^\S+(?:\s+\S+)?/)?.[0].replace(/\s+/g, ' ') ?? '';
    draft.suggestions = [{ index: 0, rules: ['Bash(' + prefix + ':*)'], destination: 'localSettings' }];
  }
  return draft;
}

function webFetch(): Draft {
  const url = 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API';
  return { ...toolRequest('WebFetch', url, { url }, tr("Write a short failure checklist for a fetch call."), 'text'),
    suggestions: [{ index: 0, rules: ['WebFetch(domain:developer.mozilla.org)'], destination: 'localSettings' }] };
}

export function demoPermission(id: string, context: DemoPermissionSource, random: () => number, now: number, kind?: DemoPermissionKind): PermissionRequestInfo {
  const roll = kind === 'question' ? 100 : random() * (kind === 'permission' ? 90 : 100);
  const variants = [
    { before: 55, available: context.commands.length, build: () => bash(select(context.commands, random), true) },
    { before: 80, available: context.files.length, build: () => edit(select(context.files, random), select(sampleChanges, random), false) },
    { before: 90, available: true, build: webFetch },
    { before: Infinity, available: true, build: () => question(random) },
  ];
  const selected = variants.find(entry => entry.available && roll < entry.before)!;
  return { id, createdAt: now, expiresAt: now + DEMO_PERMISSION_MS, ...selected.build() };
}

const remoteOperations = [
  { host: 'registry.npmjs.org', command: 'npm view vite version' },
  { host: 'pypi.org', command: 'pip index versions pytest' },
  { host: 'api.github.com', command: 'gh pr view --json title' },
];

export function demoPatchText(file: string, lines: readonly string[], add = false): string {
  let patch = '*** Begin Patch\n*** ' + (add ? 'Add' : 'Update') + ' File: ' + file + '\n';
  if (!add) patch += '@@\n';
  for (const line of lines) {
    const match = /^([+-]) (.*)$/.exec(line);
    patch += (match ? match[1] + match[2] : (add ? '+' : ' ') + line) + '\n';
  }
  return patch + '*** End Patch';
}

export function demoCodexPermission(id: string, context: DemoPermissionSource, random: () => number, now: number): PermissionRequestInfo {
  const roll = random() * 100;
  let draft: Draft;
  if (roll < 30 && context.files.length) draft = edit(select(context.files, random), select(sampleChanges, random), true);
  else if (roll < 45) {
    const request = select(remoteOperations, random);
    draft = { ...bash(request.command, false), icon: '🌐', text: tr("Network access: {0}", [request.host]) };
  } else draft = bash(context.commands.length ? select(context.commands, random) : 'npm test', false);
  return { ...draft, id, provider: 'codex', createdAt: now, expiresAt: now + DEMO_CODEX_PERMISSION_MS };
}
