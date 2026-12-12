import { tr } from '../../../shared/i18n';
import type { AgentInfo } from '../../../shared/types';
import { ownerAccess } from '../net/access';
import type { UiContext } from './context';
import type { AttachmentLabel } from './project-composer';
import { projectPathKey } from './project-icons';
import type { ProjectSkill } from './project-skills';
import type { EffortCatalog } from './project-effort';
import type { ChatModelCatalog } from './chat-model-controls';

interface Question {
  id: string;
  label: string;
  options: string[];
  other: boolean;
  secret: boolean;
}

export interface CodexMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments?: AttachmentLabel[];
  queued?: boolean;
  failed?: boolean;
}

export interface CodexTab {
  id: string;
  project: string;
  thread: string | null;
  claudeImagePilot?: boolean;
  messages: CodexMessage[];
  status: 'idle' | 'queued' | 'working' | 'waiting' | 'closing';
  error: string | null;
  workId?: string;
  startedAt?: number;
  interrupted?: { state: string; running: [string, number] | null; queued: string[] } | null;
  interruptPending?: boolean;
  canInterrupt?: boolean;
  intervention: { expiresAt?: number; id: string; title: string; detail: string; questions: Question[] } | null;
}

interface CodexTabSummary extends Omit<CodexTab, 'messages'> {
  revision: number;
  attachmentIds: string[];
}

interface Conversation { revision: number; messages: CodexMessage[] }
interface Workspace { root: string | null; projects: string[]; ready: boolean; attachments: boolean; effort?: boolean; claudeImages?: boolean; claudeTeamNative?: boolean; claudeModels?: ChatModelCatalog['models'] | null; antigravityModels?: ChatModelCatalog | null; tabs: CodexTabSummary[] }
/** Project id the server reads as the projects root itself, for work that starts before a project folder exists. */
export const ROOT_PROJECT = '.';

/** Absolute folder of a project inside the projects root, or the root itself. */
export function projectFolder(root: string, project: string): string {
  const base = root.replace(/[\\/]+$/, '');
  if (project === ROOT_PROJECT) return base;
  return base + (root.includes('\\') ? '\\' : '/') + project;
}

const emptyMessages: CodexMessage[] = [];

const endpoint = '/api/bitbuddies/codex';
const connectionError = () => tr("Could not reach Codex.");

export function conversationFileLink(tab: string, message: string, path: string): string | undefined {
  if (!message || path.length > 4096) return;
  let file = path.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i, '');
  try { file = decodeURIComponent(file); } catch { /* The name may contain a literal %. */ }
  file = file.replace(/^sandbox:/i, '').replace(/^file:\/\//i, '');
  const relative = file.replace(/^\/?[a-z]:[\\/]/i, '');
  if (relative.startsWith('//') || /[:?\u0000-\u001f\u007f]/.test(relative) ||
      !/(?:\.[a-z\d]+|(?:^|[\\/])(?:Dockerfile|Makefile|LICENSE))$/i.test(relative)) return;
  return `${endpoint}/${encodeURIComponent(tab)}/files/${encodeURIComponent(message)}/${encodeURIComponent(path)}/view`;
}

export function tabAction(id: string, action: 'turn' | 'close' | 'decision' | 'interrupt'): string {
  return `/${encodeURIComponent(id)}/${action}`;
}

async function request<T>(path = '', data?: object, base = endpoint): Promise<T> {
  const response = await fetch(base + path, data === undefined ? { cache: 'no-store', signal: AbortSignal.timeout(5000) } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(typeof result?.error === 'string' ? result.error : connectionError());
  return result as T;
}

export class CodexWorkspace {
  data: Workspace | null = null;
  refreshError = '';
  busy = false;
  readonly images = new Map<string, string>();
  private refresh: Promise<void> | null = null;
  private timer: number | undefined;
  private selectedAgent: AgentInfo | undefined;
  private conversation: (Conversation & { id: string }) | undefined;

  constructor(private ctx: UiContext) {}

  available(): boolean {
    return ownerAccess() && !this.ctx.store.replaying;
  }

  get ready(): boolean {
    return this.data?.ready === true && !this.refreshError;
  }

  retry(): Promise<void> {
    if (!this.available() || this.ctx.store.mock || this.busy) return Promise.resolve();
    if (this.refresh) return this.refresh;
    this.refreshError = '';
    const result = this.load();
    this.ctx.invalidate();
    return result;
  }

  track(dialogOpen: boolean, agent: AgentInfo | undefined): void {
    const selected = agent?.kind === 'main' && agent.provider === 'codex' && agent.status !== 'offline' ? agent : undefined;
    const selectionChanged = selected?.id !== this.selectedAgent?.id;
    this.selectedAgent = selected;
    const active = this.available() && !this.ctx.store.mock && (dialogOpen || !!selected);
    if (active && this.timer === undefined) {
      if (!this.busy) void this.load();
      this.timer = window.setInterval(() => { if (!this.busy) void this.load(); }, 1200);
    } else if (!active && this.timer !== undefined) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
    if (active && selectionChanged && !this.busy) void this.load();
  }

  agentFor(tab: Pick<CodexTab, 'project' | 'thread' | 'claudeImagePilot'>, agents = this.ctx.store.snapshot?.agents ?? []): AgentInfo | undefined {
    const root = this.data?.root;
    if (!tab.thread || !root) return undefined;
    const path = projectPathKey(projectFolder(root, tab.project));
    const rooms = this.ctx.store.snapshot?.rooms ?? [];
    const matches = agents.filter(agent => agent.kind === 'main' && (agent.provider ?? 'claude') === (tab.claudeImagePilot ? 'claude' : 'codex')
      && agent.sessionId === tab.thread && agent.status !== 'offline');
    const inProject = matches.filter(agent => rooms.some(room => room.id === agent.roomId && projectPathKey(room.path) === path));
    return inProject.length === 1 ? inProject[0] : undefined;
  }

  tabFor(agent: AgentInfo): CodexTab | undefined {
    if (!this.available() || this.ctx.store.mock || agent.kind !== 'main' || agent.provider !== 'codex') return undefined;
    const tab = this.summaryFor(agent);
    if (!tab) return undefined;
    return { ...tab, messages: this.conversation?.id === tab.id ? this.conversation.messages : emptyMessages };
  }

  private summaryFor(agent: AgentInfo): CodexTabSummary | undefined {
    return this.data?.tabs.find(tab => tab.thread === agent.sessionId && this.agentFor(tab)?.id === agent.id);
  }

  failedStart(project: string, dismissed?: ReadonlySet<string>): CodexTabSummary | undefined {
    // A turn can fail after launch. Its thread still belongs to the conversation,
    // even when the agent is no longer visible in the office.
    return this.data?.tabs.find(tab => !tab.claudeImagePilot && tab.project === project &&
      tab.status === 'idle' && !!tab.error && !tab.thread && !dismissed?.has(tab.id));
  }

  async initialPrompt(id: string): Promise<string | undefined> {
    const { messages } = await request<Conversation>(`/${encodeURIComponent(id)}/conversation`);
    return messages.find(message => message.role === 'user')?.text;
  }

  async skills(project: string): Promise<ProjectSkill[]> {
    return (await request<{ skills: ProjectSkill[] }>('/skills', { project })).skills;
  }

  effort(project: string): Promise<EffortCatalog> {
    return request<EffortCatalog>('/effort', { project });
  }

  async antigravityModels(): Promise<ChatModelCatalog | undefined> {
    if (this.data?.antigravityModels?.models?.length) return this.data.antigravityModels;
    const response = await fetch('/api/antigravity/models', { cache: 'no-store', signal: AbortSignal.timeout(14_000) });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(tr("Could not load Antigravity models."));
    return await response.json() as ChatModelCatalog;
  }

  start(data: object): Promise<{ id: string }> {
    return this.act('', data, false);
  }

  startClaudeWithSettings(data: object): Promise<{ id: string }> {
    return this.run(() => request('', data, '/api/bitbuddies/claude-image-pilot'), false);
  }

  act<T>(path: string, data: object, waitForRefresh = true): Promise<T> {
    return this.run(() => request<T>(path, data), waitForRefresh);
  }

  private async run<T>(send: () => Promise<T>, waitForRefresh: boolean): Promise<T> {
    this.busy = true;
    this.ctx.invalidate();
    try {
      const result = await send();
      const refresh = (this.refresh ?? Promise.resolve()).then(() => this.load());
      if (waitForRefresh) await refresh;
      return result;
    } finally {
      this.busy = false;
      this.ctx.invalidate();
    }
  }

  private load(): Promise<void> {
    this.refresh ??= request<Workspace>('/overview').then(async data => {
      this.data = data;
      this.refreshError = '';
      if (!this.busy && this.images.size) {
        const retain = new Set(data.tabs.flatMap(tab => tab.attachmentIds));
        for (const [id, url] of this.images) {
          if (retain.has(id)) continue;
          URL.revokeObjectURL(url);
          this.images.delete(id);
        }
      }
      const selected = this.selectedAgent;
      const tab = selected && this.summaryFor(selected);
      if (!tab || (this.conversation?.id === tab.id && this.conversation.revision >= tab.revision)) return;
      this.ctx.invalidate();
      const conversation = await request<Conversation>(`/${encodeURIComponent(tab.id)}/conversation`).catch(() => undefined);
      if (conversation && this.selectedAgent?.id === selected.id) this.conversation = { id: tab.id, ...conversation };
    }).catch(() => {
      this.refreshError = connectionError();
    }).finally(() => {
      this.refresh = null;
      this.ctx.invalidate();
    });
    return this.refresh;
  }
}
