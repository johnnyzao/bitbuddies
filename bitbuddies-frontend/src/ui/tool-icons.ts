import type { IconRef } from './circuit-icons';

/** Activity icon families shown on transcript tool rows (approved on 2026-12-08). */
export type ToolIcon = 'read' | 'edit' | 'search' | 'run' | 'web' | 'browser' | 'delegate' | 'message'
  | 'ask' | 'plan' | 'skill' | 'mcp' | 'other';

// Tool names as Claude, Codex and Gemini/Antigravity record them in the transcript.
const FAMILIES: Partial<Record<ToolIcon, readonly string[]>> = {
  read: ['Read', 'NotebookRead', 'read_file', 'read_many_files', 'view_image'],
  edit: ['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'apply_patch', 'write_file', 'replace'],
  search: ['Grep', 'Glob', 'LS', 'search', 'glob', 'search_file_content', 'list_directory', 'ToolSearch'],
  run: ['Bash', 'PowerShell', 'BashOutput', 'Monitor', 'TaskStop', 'KillShell', 'KillBash',
    'exec_command', 'shell_command', 'shell', 'local_shell', 'run_shell_command', 'write_stdin'],
  web: ['WebFetch', 'WebSearch', 'web_search', 'web_fetch', 'google_web_search'],
  delegate: ['Agent', 'Task', 'spawn_agent'],
  message: ['SendMessage'],
  ask: ['AskUserQuestion', 'request_user_input'],
  plan: ['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'update_plan', 'EnterPlanMode', 'ExitPlanMode'],
  skill: ['Skill'],
};
const BY_NAME = new Map<string, ToolIcon>(
  Object.entries(FAMILIES).flatMap(([icon, names]) => names!.map((name) => [name, icon as ToolIcon] as const)),
);
const BROWSER_SERVER = /^mcp__(claude_browser|claude-in-chrome|chrome-devtools|playwright|puppeteer|browser)/i;

/** A call whose input is a shell command (ACP sessions name tools by their title) is a command. */
export function toolIcon(name: string, inputKind?: string): ToolIcon {
  const known = BY_NAME.get(name);
  if (known) return known;
  if (BROWSER_SERVER.test(name)) return 'browser';
  if (name.startsWith('mcp__')) return 'mcp';
  return inputKind === 'command' ? 'run' : 'other';
}

export const toolIconRef = (name: string, inputKind?: string): IconRef => ['activity', toolIcon(name, inputKind)];
