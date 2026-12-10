import type { AgentInfo, Provider } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { access, ownerAccess } from '../net/access';
import { CodexWorkspace, projectFolder, ROOT_PROJECT } from './codex-workspace';
import type { UiContext } from './context';
import { projectPathKey } from './project-icons';
import { providerOf } from './provider';
import { antigravityRequest, spawnRequest, type AntigravityReply, type HostLaunchReply } from './spawn-operation';

export const transferEngine: Record<Provider, string> = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };

export class TransferNotStarted extends Error {}

export function canTransfer(ctx: UiContext, source: AgentInfo): boolean {
  return !ctx.store.replaying && (ctx.store.mock || (ctx.store.connection === 'open' && ownerAccess() && access().terminal &&
    (providerOf(source) !== 'claude' || access().spawn)));
}

const pause = () => new Promise(resolve => setTimeout(resolve, 600));

export async function launchTransfer(ctx: UiContext, source: AgentInfo, folder: string, text: string): Promise<AgentInfo> {
  const provider = providerOf(source);
  const path = projectPathKey(folder);
  const matches = (agent: AgentInfo) => agent.kind === 'main' && agent.sessionId !== source.sessionId &&
    providerOf(agent) === provider && agent.status !== 'offline' && projectPathKey(ctx.store.room(agent.roomId)?.path ?? '') === path;
  const waitFor = async (probe: () => AgentInfo | undefined | Promise<AgentInfo | undefined>) => {
    const until = Date.now() + 85_000;
    while (Date.now() < until && !ctx.signal?.aborted) {
      const target = await probe();
      if (target && matches(target)) return target;
      await pause();
    }
    throw new Error(tr('The new session could not be confirmed. Check the chat list before trying again.'));
  };
  const checkSource = () => {
    const live = ctx.agent(source.id);
    if (!live || live.sessionId !== source.sessionId || !canTransfer(ctx, live) || live.projectInferred ||
        projectPathKey(ctx.store.room(live.roomId)?.path ?? '') !== path) {
      throw new TransferNotStarted(tr('The source session or its project is no longer available.'));
    }
  };
  checkSource();
  if (ctx.store.mock) {
    const target = ctx.store.snapshot?.agents.find(matches);
    if (!target) throw new TransferNotStarted(tr('The new session could not be confirmed. Check the chat list before trying again.'));
    return target;
  }
  if (provider === 'codex') {
    const workspace = new CodexWorkspace(ctx);
    await workspace.retry();
    const root = workspace.data?.root;
    const project = root && [ROOT_PROJECT, ...(workspace.data?.projects ?? [])].find(id => projectPathKey(projectFolder(root, id)) === path);
    if (!workspace.ready || !project) throw new TransferNotStarted(tr('Codex is not available for this project.'));
    checkSource();
    const { id } = await workspace.start({ project, text });
    return waitFor(async () => {
      await workspace.retry();
      const tab = workspace.data?.tabs.find(item => item.id === id);
      if (tab?.error && !tab.thread) throw new TransferNotStarted(tab.error);
      return tab && workspace.agentFor(tab);
    });
  }
  const request = provider === 'claude' ? spawnRequest<HostLaunchReply> : antigravityRequest<AntigravityReply>;
  let reply: HostLaunchReply & Partial<AntigravityReply> = await request('', {
    folder, prompt: text, ...(provider === 'claude' ? { inOffice: true } : {}),
  });
  return waitFor(async () => {
    if (reply.status === 'queued' || reply.status === 'sent') reply = await request('/' + encodeURIComponent(reply.id));
    if (reply.status === 'failed') throw new TransferNotStarted(reply.error || tr('Could not send the request.'));
    if (reply.status !== 'opened') return;
    if (provider === 'antigravity') return reply.agentId ? ctx.agent(reply.agentId) : undefined;
    if (!reply.jobId || reply.how !== 'cli') return;
    return ctx.store.snapshot?.agents.find(agent => agent.claudeJobId === reply.jobId && matches(agent));
  });
}
