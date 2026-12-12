// Data exchanged by the BitBuddies backend, browser client and local tools.
// Older snapshots can omit optional fields. Keep existing wire keys and values readable.

import type { AppearanceParts } from './appearance';

export type AgentKind = 'main' | 'sub';

/** Identifies the session provider. Older records without a provider are read as Claude Code. */
export type Provider = 'claude' | 'codex' | 'antigravity';

/** Display state. Use the permission and shell records for details rather than inferring them from the status. */
export type AgentStatus = 'working' | 'waiting' | 'idle' | 'shell' | 'done' | 'offline';

/** A command or monitor that has started but does not yet have a terminal result. */
export interface ShellJob {

  /** Correlates the start and result for this command. */
  id: string;

  label: string;

  /** Display copy of the command, with sensitive data removed. */
  command?: string;

  /** Start time in milliseconds since the Unix epoch. */
  startedAt: number;

  /** Whether the session can finish its turn while the job remains active. */
  background: boolean;

  kind: 'shell' | 'monitor';
}

export type ActivityKind =
  | 'prompt'
  | 'think'
  | 'respond'
  | 'read'
  | 'search'
  | 'edit'
  | 'write'
  | 'run'
  | 'test'
  | 'git'
  | 'web'
  | 'browser'
  | 'plan'
  | 'delegate'
  | 'communicate'
  | 'ask'
  | 'mcp'
  | 'skill'
  | 'wait'
  | 'error'
  | 'compact'
  | 'done'
  | 'other';

/** A display-safe projection of a session event, suitable for the feed and the agent card. */
export interface Activity {

  id: string;
  kind: ActivityKind;

  icon: string;

  text: string;

  detail?: string;

  tool?: string;

  at: number;
  durationMs?: number;
  error?: boolean;

  questions?: AskQuestion[];
}

/** A question from the provider. The question and option indices address the original request. */
export interface AskQuestion {

  /** Use this original position even when invalid earlier entries were dropped. */
  index: number;
  question: string;
  header?: string;
  multiSelect?: boolean;

  /** The returned choice refers to the original option index. */
  options: Array<{ index: number; label: string; description?: string }>;
}

export type TaskStatus = 'pending' | 'in_progress' | 'completed';

/** Visible progress for one task in the session. */
export interface TaskItem {
  id: string;
  title: string;
  status: TaskStatus;

  activeForm?: string;
}

/** Counters attributed to a session rather than to the whole account. */
export interface AgentStats {
  toolCalls: number;

  tokensIn: number;
  tokensOut: number;
  costUSD?: number;
  linesAdded?: number;
  linesRemoved?: number;

  subagents: number;
}

export type ContextCategory = 'systemPrompt' | 'systemTools' | 'mcpTools' | 'mcpInstructions' | 'customAgents'
  | 'memoryFiles' | 'skills' | 'messages' | 'freeSpace' | 'compactionReserve';

/** An estimated point-in-time reading from Claude Code's native /context command. */
export interface ContextBreakdown {
  readAt: number;
  categories: { kind: ContextCategory; tokens: number }[];
  /** The reported compaction window, not a measured trigger or the model's full window. */
  compactionWindow?: number;
}

/** How much of the model's context window the session occupies, from its own transcript. */
export interface AgentContext {
  /** Tokens the last model call carried. Absent right after a compaction until the next call. */
  used?: number;
  /** The model's context window, when the engine records it. */
  limit?: number;
  measuredAt: number;
  lastCompaction?: { at: number; before?: number; after?: number; automatic?: boolean };
  breakdown?: ContextBreakdown;
}

/** An MCP server the session's configuration declares. Secrets never reach the browser. */
export interface ConnectorInfo {
  name: string;
  transport?: 'stdio' | 'http' | 'sse' | 'ws';
  /** `user`: every project; `local`: this project, private; `project`: shared project file; `plugin`. */
  origin: 'user' | 'local' | 'project' | 'plugin';
  /** The file name that declares it, never its path. */
  file: string;
  plugin?: string;
  enabled: boolean;
}

export interface ConnectorReading {
  state: 'ready' | 'pending' | 'unavailable';
  connectors: ConnectorInfo[];
  readAt?: number;
  runtime?: { readAt: number; servers: ConnectorRuntime[] };
}

/** Observed by the agent's own engine, not inferred from its configuration. */
export interface ConnectorRuntime {
  name: string;
  state: 'starting' | 'connected' | 'authenticationRequired' | 'failed' | 'disabled';
  toolCount?: number;
  tools?: string[];
}

/** The current office projection of a main session or subagent. */
export interface AgentInfo {
  claudeJobId?: string;

  /** Opaque identifier. Use it as supplied instead of deriving it from the room or display name. */
  id: string;
  kind: AgentKind;

  provider?: Provider;

  /** The office ID of the session that started this subagent. */
  parentId?: string;
  roomId: string;
  detectedProjects?: string[];
  projectInferred?: boolean;

  name: string;

  look: 'f' | 'm';

  role: string;

  title?: string;

  task?: string;
  sessionId: string;

  /** Links the agent to an entry in the accounts array when the profile is known. */
  account: string;

  /** Set only when the BitBuddies registry links this session to a request from the person's Dot. */
  dot?: DotOrigin;
  status: AgentStatus;

  waitingFor?: string;

  activity?: Activity;

  recent: Activity[];

  /** Latest confirmed file edits, as paths relative to the session working directory. */
  changedFiles?: string[];
  tasks: TaskItem[];

  shells?: ShellJob[];
  model?: string;
  gitBranch?: string;
  permissionMode?: string;
  startedAt: number;
  lastEventAt: number;

  statusSince: number;
  stats: AgentStats;

  /** Context window occupancy, for main sessions whose engine records it. */
  context?: AgentContext;

  /** Keeps the simulated identity stable without requiring stored sprite data. */
  seed: number;

  appearanceSeed?: number;

  parts?: AppearanceParts;

  custom?: true;

  background?: boolean;

  /** The request currently shown on the agent card, when present. */
  permission?: PermissionRequestInfo;

  /** Whether the session has advertised message delivery. This is not an authorization decision. */
  canMessage?: boolean;

  /** An Antigravity session that BitBuddies runs in the background over ACP. */
  acp?: true;
}

/** A project folder represented on the office floor plan. */
export interface RoomInfo {

  id: string;

  name: string;

  path: string;

  /** Server-assigned ordering. The client places the room on its own floor plan. */
  slot: number;

  seed: number;
  createdAt: number;

  effect?: RoomEffect;
}

/** A time-bounded room effect produced by a confirmed live event. */
export interface RoomEffect {
  kind: 'party' | 'alarm' | 'ci_running';

  text: string;

  at: number;

  until: number;

  agentId?: string;

  branch?: string;
}

/** The latest release-check state. A failed refresh can coexist with a previously known release. */
export interface UpdateStatus {

  state: 'off' | 'pending' | 'ok' | 'error';

  repo?: string;

  checkedAt?: number;

  latest?: string;

  url?: string;

  publishedAt?: number;

  available: boolean;

  error?: string;
}

/** A configured input that can report sessions to the office. */
export interface SourceInfo {

  label: string;

  provider?: Provider;
  path: string;

  sessions: number;
  ok: boolean;
  error?: string;
}

/** One measured quota window. The reset timestamp determines whether the reading is still applicable. */
export interface UsageWindow {

  utilization: number;

  resetsAt?: number;
}

/** An additional quota pool reported under the same account (e.g. Claude & GPT inside Antigravity). */
export interface UsageGroup {
  id: string;
  label: string;
  fiveHour?: UsageWindow;
  sevenDay?: UsageWindow;
}

/** A quota reading with the original capture time and source. */
export interface AccountUsage {

  fiveHour?: UsageWindow;

  sevenDay?: UsageWindow;
  sevenDayOpus?: UsageWindow;
  sevenDaySonnet?: UsageWindow;

  groups?: UsageGroup[];

  source: 'cache' | 'statusline' | 'codex' | 'antigravity';

  via?: 'mod' | 'tap';

  /** No usable allowance was reported. This is not a measured zero. */
  noQuota?: boolean;

  fetchedAt: number;
}

/** One banked quota reset credit returned by a provider. */
export interface BankedResetCredit {
  id: string;
  resetType: string;
  status: string;
  grantedAt: number;
  expiresAt?: number;
  title?: string;
  description?: string;
}

/** Banked reset credits and optional refreshed windows for an account. */
export interface BankedResetsSnapshot {
  availableCount: number;
  credits: BankedResetCredit[];
  fiveHour?: UsageWindow;
  sevenDay?: UsageWindow;
  fetchedAt: number;
}

export type BankedResetOutcome = 'reset' | 'nothingToReset' | 'noCredit' | 'alreadyRedeemed' | 'unknown';

/** Result of redeeming a banked reset credit. */
export interface BankedResetConsumeResult {
  outcome: BankedResetOutcome | string;
  snapshot?: BankedResetsSnapshot;
}

/** An account badge and, when available, a usage reading for that profile. */
export interface AccountInfo {

  id: string;

  provider?: Provider;

  short: string;

  name: string;
  email?: string;
  organization?: string;

  plan?: string;

  color: string;
  configDir: string;

  sessions: number;

  codexHooksObserved?: boolean;
  usage?: AccountUsage;

  usageStatus: 'ok' | 'stale' | 'disabled';
}

/** A complete office view at a server revision. */
export interface OfficeSnapshot {

  rev: number;
  serverTime: number;
  rooms: RoomInfo[];
  agents: AgentInfo[];

  ptys?: PtyInfo[];

  accounts: AccountInfo[];
  meta: {
    demo: boolean;
    sources: SourceInfo[];
    startedAt: number;
    version: string;

    build?: string;

    terminal?: boolean;

    messages?: boolean;

    pty?: PtyStatus;

    updates?: UpdateStatus;
  };
}

/** Whether the dev server behind a preview answers: not yet, now, or no longer. */
export type PreviewState = 'starting' | 'ready' | 'offline';

/** A dev server or a static site that an agent shows in the office on its own port. */
export interface PreviewInfo {
  /** Public origin when the preview is behind the personal office gateway. */
  origin?: string;
  id: string;
  /** The office port where the page opens. */
  port: number;
  /** The port on the agent machine. Absent when the office serves a static snapshot. */
  target?: number;
  label: string;
  project?: string | null;
  /** The session that registered it. */
  session?: string | null;
  created: number;
  /** Changes when the agent republishes this static site. */
  revision?: number;
  state: PreviewState;
}

/** Capabilities offered to this client. The server still checks access on each protected operation. */
export interface AccessInfo {
  remote: boolean;
  local: boolean;
  permissions: boolean;
  messages: boolean;
  terminal: boolean;

  spawn: boolean;

  /** Whether Antigravity sessions can start over ACP from the Project Center. */
  antigravity?: boolean;

  /** The office owner: a browser on the host, or a remote session with full access. */
  owner?: boolean;

  /** Whether this browser runs on the office machine, where host actions such as opening a folder happen. */
  onHost?: boolean;
  /** Name of the selected personal executor, supplied by the office gateway. */
  executor?: string;
}

/** A session event with the room and agent names known when it was published. */
export interface FeedItem {
  id: string;
  agentId: string;
  roomId: string;
  agentName: string;
  roomName: string;

  account?: string;
  activity: Activity;
}

export type NoticeLevel = 'info' | 'success' | 'warn' | 'alert';

/** An event shown to the user. It can refer to an agent, a room, both, or neither. */
export interface Notice {
  id: string;
  level: NoticeLevel;
  text: string;
  agentId?: string;
  roomId?: string;
  at: number;
}

/** Message variants sent over the office event stream. */
export type ServerMessage =
  | { type: 'snapshot'; data: OfficeSnapshot }
  | { type: 'feed'; data: FeedItem[] }
  | { type: 'notice'; data: Notice };

/** One agent projection with its recent display history. */
export interface AgentDetail {
  agent: AgentInfo;

  history: Activity[];
}

/** Status returned by the local mod endpoints. */
export interface ModSummary {

  version: string;

  agents: number;
  working: number;

  waiting: ModWaitingAgent[];
}

/** An agent waiting for a decision that can be presented by the local tools. */
export interface ModWaitingAgent {

  id: string;
  name: string;

  room: string;

  account: string;

  waitingFor: string;

  since?: number;

  answerable: boolean;
}

/** Presentation format for command arguments shown in the transcript. */
export type TerminalInputKind = 'command' | 'diff' | 'json' | 'text';

/** One transcript entry. Tool results point back to their tool-use entry. */
export type TerminalEntry =

  | { kind: 'user'; id: string; at: number; text: string }

  | { kind: 'assistant'; id: string; at: number; text: string }

  | { kind: 'thinking'; id: string; at: number; text?: string }

  | { kind: 'tool'; id: string; at: number; tool: string; title: string; input?: string; inputKind?: TerminalInputKind; questions?: AskQuestion[] }

  | { kind: 'result'; id: string; at: number; toolUseId: string; text: string; error?: boolean; truncated?: boolean }

  | { kind: 'system'; id: string; at: number; text: string; detail?: string; level?: 'info' | 'warn' | 'error' };

/** The initial transcript window. The truncated flag tells the viewer that older entries were omitted. */
export interface TerminalInit {
  agentId: string;

  entries: TerminalEntry[];

  truncated: boolean;
}

/** The initial transcript window followed by append batches. */
export type TerminalMessage = { type: 'init'; data: TerminalInit } | { type: 'append'; data: TerminalEntry[] };

/** An indexed conversation. An agent ID may be set while the session is present in the office. */
export interface RecentSession {

  account: string;

  provider?: Provider;
  sessionId: string;

  project?: string;

  projectDir: string;

  title?: string;

  firstAt?: number;
  lastAt: number;

  size: number;

  open: boolean;
  agentId?: string;

  changedFiles?: string[];

  /** Set only when the BitBuddies registry links this session to a request from the person's Dot. */
  dot?: DotOrigin;
}

/** A Dot request recorded by BitBuddies when it opened the Codex session itself. */
export interface DotOrigin {
  name: string;
  requestId: string;
}

export type DeliveryAttachmentKind = 'image' | 'pdf' | 'video' | 'page' | 'text' | 'file';

/** Display information for an attachment. Use its ID when opening it through the API. */
export interface DeliveryAttachment {

  id: string;
  name: string;
  kind: DeliveryAttachmentKind;

  caption?: string;

  capture?: boolean;
}

/** One completed piece of work with its request, response and attachment list. */
export interface DeliveryInfo {

  id: string;
  account: string;
  provider?: Provider;
  sessionId: string;

  agentId?: string;

  agentName?: string;
  project?: string;

  request: string;

  headline: string;

  summary?: string;

  text: string;
  startedAt: number;
  finishedAt: number;

  tools: number;
  edited: number;
  attachments: DeliveryAttachment[];
}

export interface DeliveriesResponse {
  deliveries: DeliveryInfo[];
}

export interface RecentSessionsResponse {
  sessions: RecentSession[];

  days: number;
  limit: number;
}

/** A provider-supplied rule and its storage destination. */
export interface PermissionSuggestionInfo {

  index: number;

  rules: string[];

  destination: string;
}

/** One visible request. Other requests can wait behind it without sharing its decision. */
export interface PermissionRequestInfo {
  id: string;

  provider?: Provider;

  tool: string;

  title: string;

  text: string;
  icon: string;

  /** A display-safe excerpt of the submitted arguments. */
  input?: string;
  inputKind?: TerminalInputKind;

  subagent?: string;

  suggestions?: PermissionSuggestionInfo[];

  questions?: AskQuestion[];

  /** Claude transcript call linked to this live request, when observed. */
  questionUseId?: string;

  /** Number of additional requests for this agent after this one. */
  queued?: number;
  createdAt: number;

  /** Office response deadline in server epoch milliseconds. */
  expiresAt: number;
}

/** An answer keyed by the original question index, not its position in the rendered form. */
export interface PermissionAnswer {

  question: number;

  options?: number[];

  other?: string;
}

/** The selected action for the request. Provider-specific options remain optional. */
export interface PermissionDecision {

  behavior: 'allow' | 'deny' | 'terminal' | 'answer';

  message?: string;

  interrupt?: boolean;

  suggestion?: number;

  answers?: PermissionAnswer[];
}

/** Receipt states. Queue acceptance is distinct from confirmed delivery. */
export type OutboxStatus = 'queued' | 'sent' | 'delivered' | 'uncertain' | 'failed';

/** The current receipt for a message addressed to an agent. */
export interface OutboxMessage {
  id: string;

  agentId: string;
  status: OutboxStatus;
  error?: string;
  createdAt: number;

  updatedAt: number;
}

/** Host terminal capability and the reason it is unavailable, when applicable. */
export interface PtyStatus {
  enabled: boolean;
  antigravity?: boolean;

  reason?: string;
}

/** An integrated terminal session and its association with the office. */
export interface PtyInfo {
  id: string;
  pid: number;
  /** `claude` marks a host terminal attached to a Claude Code background session. */
  provider?: 'antigravity' | 'claude';
  project?: string;
  /** The background job a `claude` host terminal is attached to. */
  attachedJob?: string;
  cwd: string;
  account: string;
  agentId: string;

  resumed?: string;

  fromAgent?: string;
  startedAt: number;
  exitedAt?: number;
  exitCode?: number;
}

/** A queued message made available to a receiving session. */
export interface InboxMessage {
  id: string;

  text: string;
}
