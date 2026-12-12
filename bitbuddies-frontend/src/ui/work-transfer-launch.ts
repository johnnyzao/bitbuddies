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
  return !ctx.visit && !ctx.store.replaying && source.status !== 'offline' && !ctx.prefs.hiddenAccounts.includes(source.account) && (ctx.store.mock || (ctx.store.connection === 'open' && ownerAccess() && access().terminal &&
    (providerOf(source) !== 'claude' || access().spawn)));
}

const pause = () => new Promise(resolve => setTimeout(resolve, 600));

export type TransferReceipt = { started: number; launch?: string; target?: { session: string; account: string } };

export function matchesTransfer(ctx: UiContext, source: AgentInfo, folder: string, agent: AgentInfo): boolean {
  return !!folder && !agent.projectInferred && agent.kind === 'main' && !!agent.sessionId && agent.sessionId !== source.sessionId &&
    providerOf(agent) === providerOf(source) && agent.status !== 'offline' && !ctx.prefs.hiddenAccounts.includes(agent.account) &&
    projectPathKey(ctx.store.room(agent.roomId)?.path ?? '') === projectPathKey(folder);
}

function unique(agents: readonly AgentInfo[], matches: (agent: AgentInfo) => boolean) {
  const found = agents.filter(matches);
  if (found.length === 1) return found[0];
}

/** Re-read the exact launch or session. No prompt, project search or launch on this path. */
export async function recoverTransfer(ctx: UiContext, source: AgentInfo, receipt: TransferReceipt): Promise<AgentInfo | undefined> {
  const folder = ctx.store.room(source.roomId)?.path;
  const valid = () => {
    const current = ctx.agent(source.id);
    return !!current && current.account === source.account && current.sessionId === source.sessionId &&
      providerOf(current) === providerOf(source) && !current.projectInferred && canTransfer(ctx, current) &&
      ctx.store.room(current.roomId)?.path === folder && !ctx.signal?.aborted;
  };
  if (!folder || !valid()) return;
  const match = (agent: AgentInfo) => matchesTransfer(ctx, source, folder, agent);
  const target = receipt.target;
  if (target) return unique(ctx.store.liveSnapshot?.agents ?? [], agent => match(agent)
    && agent.sessionId === target.session && agent.account === target.account);
  const id = receipt.launch;
  if (!id || id.length > 256 || id === '.' || id === '..' || ctx.store.mock || receipt.started !== ctx.store.liveSnapshot?.meta.startedAt) return;
  const provider = providerOf(source);
  let agent: AgentInfo | undefined;
  if (provider === 'codex') {
    const workspace = new CodexWorkspace(ctx);
    await workspace.retry();
    const tab = workspace.data?.tabs.find(item => item.id === id);
    if (workspace.ready && tab?.thread) agent = workspace.agentFor(tab);
  } else {
    const path = '/' + encodeURIComponent(id);
    const reply = provider === 'claude' ? await spawnRequest<HostLaunchReply>(path) : await antigravityRequest(path);
    if (reply.id !== id || reply.status !== 'opened') return;
    if ('agentId' in reply && provider === 'antigravity' && reply.agentId) agent = ctx.agent(reply.agentId);
    if ('how' in reply && reply.how === 'cli' && provider === 'claude' && reply.jobId) {
      agent = unique(ctx.store.liveSnapshot?.agents ?? [], a => match(a) && a.claudeJobId === reply.jobId);
    }
  }
  if (valid() && receipt.started === ctx.store.liveSnapshot?.meta.startedAt && agent && match(agent)) return agent;
}

export async function launchTransfer(ctx: UiContext, source: AgentInfo, folder: string, text: string,
  registered: (id: string) => void): Promise<AgentInfo> {
  const provider = providerOf(source);
  const path = projectPathKey(folder);
  const matches = (agent: AgentInfo) => matchesTransfer(ctx, source, folder, agent);
  const waitFor = async (probe: () => AgentInfo | undefined | Promise<AgentInfo | undefined>) => {
    const until = Date.now() + 85_000;
    while (Date.now() < until && !ctx.signal?.aborted) {
      if (!canTransfer(ctx, source)) break;
      const target = await probe();
      if (target && matches(target) && canTransfer(ctx, source) && !ctx.signal?.aborted) return target;
      await pause();
    }
    throw new Error(tr('The new session could not be confirmed. Check the chat list before trying again.'));
  };
  const checkSource = () => {
    const live = ctx.agent(source.id);
    if (!live || live.sessionId !== source.sessionId || live.account !== source.account || providerOf(live) !== provider || !canTransfer(ctx, live) || live.projectInferred ||
        projectPathKey(ctx.store.room(live.roomId)?.path ?? '') !== path) {
      throw new TransferNotStarted(tr('The source session or its project is no longer available.'));
    }
  };
  checkSource();
  if (ctx.store.mock) {
    const target = unique(ctx.store.snapshot?.agents ?? [], matches);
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
    registered(id);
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
  const launch = reply.id;
  registered(launch);
  return waitFor(async () => {
    if (reply.status === 'queued' || reply.status === 'sent') reply = await request('/' + encodeURIComponent(reply.id));
    if (reply.id !== launch) throw new Error('Unexpected launch id');
    if (reply.status === 'failed') throw new TransferNotStarted(reply.error || tr('Could not send the request.'));
    if (reply.status !== 'opened') return;
    if (provider === 'antigravity') return reply.agentId ? ctx.agent(reply.agentId) : undefined;
    if (!reply.jobId || reply.how !== 'cli') return;
    return unique(ctx.store.liveSnapshot?.agents ?? [], agent => agent.claudeJobId === reply.jobId && matches(agent));
  });
}
