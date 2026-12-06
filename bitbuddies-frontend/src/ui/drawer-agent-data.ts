import { tr } from '../../../shared/i18n';
import type { AccessInfo, AccountInfo, AgentInfo, Provider, RoomInfo } from '../../../shared/types';
import { formatDateTime, formatDuration, formatInt, formatTokens, formatUSD, permissionLabel, plural, prettyModel, relativeTime } from './format';
import { activityFallback, shellBoxText, shellStage, shellWaitIn, sortByUrgency, visibleShells } from './model';
import { codexApprovalLabel, providerOf } from './provider';
import { ANTIGRAVITY_TERMINAL_HINT, TERMINAL_UNAVAILABLE_HINT } from './terminal';

type TerminalInputs = {
  id: string;
  provider: Provider;
  live: boolean;
  feature: boolean;
  transcript: boolean;
  openId: string | null | undefined;
  interactive: boolean;
  takeover: boolean;
  replay: boolean;
  access: Pick<AccessInfo, 'terminal' | 'remote'>;
  /** An Antigravity session run by BitBuddies over ACP, with a readable transcript. */
  acp?: boolean;
};

/** Present server-controlled terminal availability without granting any new capability. */
export function terminalInDrawer(input: TerminalInputs) {
  const { id, provider, live, feature, transcript, openId, interactive, takeover, replay, access, acp } = input;
  const label = tr("Open terminal");
  if (provider === 'antigravity' && !interactive && !acp) {
    return { enabled: false, expanded: false, label, badge: '', hint: ANTIGRAVITY_TERMINAL_HINT };
  }
  const available = feature && (access.terminal || (provider === 'antigravity' && interactive && !access.remote));
  const expanded = openId === id;
  const route = id ? interactive ? 'interactive' : !transcript && takeover ? 'external' : 'read' : 'none';
  const badges = { none: '', interactive: tr("interactive"), external: tr("in another terminal"), read: tr("live") };
  const base = { label, badge: badges[route], enabled: false, expanded };
  if (expanded) return { ...base, enabled: true, label: tr("Close terminal"), hint: tr("Close the terminal (T)") };
  if (!available) {
    const hint = replay
      ? tr("Return to the live office to use the terminal. The replay shows office activity, not the conversation at that time.")
      : transcript && access.remote
        ? tr("The terminal isn't enabled for remote access (BITBUDDIES_REMOTE_ALLOW).")
        : TERMINAL_UNAVAILABLE_HINT;
    return { ...base, hint };
  }
  if (!live) return { ...base, hint: tr("The agent has already left the office.") };
  switch (route) {
    case 'read': return {
      ...base, enabled: true,
      hint: tr("Read the live conversation from {0}{1}. Shortcut: T.", [
        provider === 'codex' ? 'Codex' : provider === 'antigravity' ? 'Antigravity' : tr("the Claude Code terminal"),
        takeover ? tr(". Use Take over here to move it to this terminal") : '',
      ]),
    };
    case 'interactive': return { ...base, enabled: true, hint: tr("Open this session's terminal, which runs here in BitBuddies (T)") };
    default: return { ...base, enabled: true, hint: tr("The session uses another terminal. Press T to view it here, then take over if you want to type.") };
  }
}

export function agentProject(agent: AgentInfo, room: RoomInfo | undefined, account: AccountInfo | undefined) {
  const folder = room?.name ?? agent.roomId;
  const paths = agent.detectedProjects ?? [];
  const names = paths.map(path => path.split(/[\\/]/).at(-1) ?? path);
  const note = names.length > 0 ? tr("Detected projects: {0}", [names.join(', ')]) : '';
  let projectTitle = folder;
  if (agent.projectInferred) projectTitle = tr("{0} (inferred project)", [folder]);
  else if (note) projectTitle += ' · ' + note;
  const hints: string[] = [];
  if (room) hints.push(tr("{0}\nClick to view the room", [room.path]));
  if (note) hints.push(note);
  const plan = providerOf(agent) === 'codex' && account?.plan ? tr("{0} plan", [account.plan]) : '';
  return { projectTitle, projectHint: hints.join('\n'), accountSubtitle: account?.email ?? plan };
}

export function agentActivity(actor: AgentInfo, at: number) {
  const event = actor.activity;
  const status = {
    icon: event?.icon ?? '·', description: event?.text ?? activityFallback(actor),
    detail: event?.detail ?? '', failed: Boolean(event?.error), time: '',
  };
  if (event) {
    status.time = relativeTime(event.at, at);
    if (event.durationMs && event.kind !== 'done' && !/\d\s?(?:ms|s|min|h)\b/.test(event.text)) {
      status.time += ' · levou ' + formatDuration(event.durationMs);
    }
  }
  return status;
}

export function agentCounters(agent: AgentInfo, moment: number) {
  const stats = agent.stats;
  const codex = providerOf(agent) === 'codex';
  const mode = agent.permissionMode;
  const usage = {
    tools: formatInt(stats.toolCalls),
    tokensIn: formatTokens(stats.tokensIn),
    tokensOut: formatTokens(stats.tokensOut),
    cost: stats.costUSD === undefined ? null : formatUSD(stats.costUSD),
    subs: agent.kind === 'main' ? formatInt(stats.subagents) : null,
    model: prettyModel(agent.model),
    branch: agent.gitBranch ?? null,
    perm: agent.kind === 'main' ? (codex ? (mode ? codexApprovalLabel(mode) : null) : permissionLabel(mode)) : null,
    start: formatDateTime(agent.startedAt),
    duration: formatDuration(moment - agent.startedAt),
    bg: agent.background ? tr("In the background") : null,
  };
  const edits = stats.linesAdded === undefined && stats.linesRemoved === undefined ? null : {
    plus: '+' + formatInt(stats.linesAdded ?? 0),
    minus: '−' + formatInt(stats.linesRemoved ?? 0),
  };
  return { usage, edits, modeLabel: codex ? tr("Approvals") : tr("Permissions") };
}

export function agentCommands(agent: AgentInfo, live: boolean, team: readonly AgentInfo[], now: number) {
  const groupWait = live ? shellWaitIn(agent, team, now) : null;
  const ownJobs = live ? visibleShells(agent, now) : [];
  const jobs = ownJobs.length === 0 && groupWait ? groupWait.jobs : ownJobs;
  const status = groupWait ? 'shell' as const : agent.status;
  const since = groupWait?.foreground ? groupWait.since : agent.statusSince;
  if (!groupWait) return { status, since, jobs, wait: null };
  const step = shellStage(now - groupWait.since);
  return {
    status, since, jobs,
    wait: {
      label: shellBoxText(groupWait), mood: `${step.emoji} ${step.text}`,
      next: step.nextIn === null ? '' : tr("Next phase in {0}", [formatDuration(Math.max(1000, step.nextIn))]),
    },
  };
}

export function agentTeam(agent: AgentInfo, members: readonly AgentInfo[], resolve: (id: string) => AgentInfo | undefined) {
  if (agent.kind !== 'main') {
    const owner = agent.parentId && resolve(agent.parentId);
    return { title: tr("Owner"), count: '', rows: owner ? [owner] : [], empty: tr("The parent session has left the office.") };
  }
  const rows = sortByUrgency(members.filter(member => member.parentId === agent.id));
  const launched = agent.stats.subagents;
  const empty = launched ? tr("No subagents are active. Session total: {0}.", [plural(launched, tr("launched"), tr("started"))])
    : tr("No subagents launched yet.");
  return { title: tr("Subagents"), count: rows.length ? String(rows.length) : '', rows, empty };
}

export function agentWaitingNotice(input: {
  agent: AgentInfo;
  live: boolean;
  provider: Provider;
  room?: RoomInfo;
  account?: AccountInfo;
  inlinePermission: boolean;
  canAnswerLocally: boolean;
}) {
  const { agent, live, provider, room, account, inlinePermission, canAnswerLocally } = input;
  if (!live || agent.status !== 'waiting') return { show: false, text: '', question: undefined, showHint: false };

  const name = account?.name ?? agent.account;
  const host = provider === 'codex' ? tr("Codex{0}", [/codex/i.test(name) ? '' : ` (${name})`]) : tr("the {0} terminal", [name]);
  const note = agent.waitingFor ? `: ${agent.waitingFor}` : '.';
  const text = tr("Go to {0} in {1} to reply{2}", [host, room?.name ?? tr("your project"), note]);
  const question = provider !== 'codex' && agent.activity?.kind === 'ask' ? agent.activity : undefined;
  return { show: !inlinePermission, text, question, showHint: !!question?.questions?.length && !inlinePermission && canAnswerLocally };
}
