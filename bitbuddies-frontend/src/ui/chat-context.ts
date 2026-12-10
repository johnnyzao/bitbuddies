import { intlLocale, tr } from '../../../shared/i18n';
import type { AgentContext, AgentInfo, ConnectorInfo, ConnectorReading, ConnectorRuntime, ContextBreakdown, ContextCategory, Provider } from '../../../shared/types';
import { h, setHidden, setText } from './dom';
import { formatClock, formatDateTime } from './format';
import { contextLevel, contextShare } from './chat-context-level';
import { providerOf } from './provider';
import './chat-context.css';


const compact = new Intl.NumberFormat(intlLocale(), { notation: 'compact', maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat(intlLocale(), { style: 'percent', maximumFractionDigits: 0 });
const SVG = 'http://www.w3.org/2000/svg';

export const tokens = (value: number): string => compact.format(value);

function describe(context: AgentContext | undefined): string {
  const share = contextShare(context);
  if (!context || context.used === undefined) return tr('Context unavailable for this session. See the panel for details.');
  if (share === undefined) return tr('Context: {0} tokens in use. See the panel for details.', [tokens(context.used)]);
  const level = contextLevel(context);
  const warning = level === 'over' ? ' ' + tr('Almost full.') : level === 'near' ? ' ' + tr('Filling up.') : '';
  return tr('Context {0} used, {1} of {2}.', [percent.format(share), tokens(context.used), tokens(context.limit ?? 0)])
    + warning + ' ' + tr('See the panel for details.');
}

/** A 12 × 12 pixel ring with the share of the context window, beside the composer. */
export class ContextRing {
  readonly el: HTMLButtonElement;
  private readonly value = h('span', { class: 'ui-chat__ring-value', attrs: { 'aria-hidden': 'true' } });
  private readonly cells: { rect: SVGRectElement; turn: number; hatch: boolean }[] = [];
  private key = '';

  constructor(reveal: () => void) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('class', 'ui-chat__ring-art');
    svg.setAttribute('aria-hidden', 'true');
    for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
      const dx = x + .5 - 6;
      const dy = y + .5 - 6;
      const distance = Math.hypot(dx, dy);
      if (distance < 3.9 || distance > 6.05) continue;
      const rect = document.createElementNS(SVG, 'rect');
      Object.entries({ x, y, width: 1, height: 1 }).forEach(([name, value]) => rect.setAttribute(name, String(value)));
      svg.append(rect);
      this.cells.push({ rect, turn: ((Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI), hatch: (x + y) % 3 === 0 });
    }
    this.el = h('button', { type: 'button', class: 'ui-chat__ring bb-press', hidden: true, on: { click: reveal } });
    this.el.append(svg, this.value);
  }

  update(agent: AgentInfo | undefined): void {
    const shown = agent?.kind === 'main';
    setHidden(this.el, !shown);
    if (!shown) return;
    const context = agent.context;
    const share = contextShare(context);
    const level = contextLevel(context);
    const label = describe(context);
    const key = JSON.stringify([share === undefined ? null : Math.round(share * 48), level, label]);
    if (key === this.key) return;
    this.key = key;
    this.el.dataset.level = level;
    this.el.setAttribute('aria-label', label);
    this.el.title = label;
    setText(this.value, share !== undefined ? percent.format(share) : context?.used !== undefined ? tokens(context.used) : '—');
    for (const cell of this.cells) {
      const on = share === undefined ? cell.hatch && context?.used === undefined : cell.turn < share;
      cell.rect.setAttribute('class', share === undefined && context?.used === undefined ? (cell.hatch ? 'is-hatch' : '') : on ? 'is-on' : '');
    }
  }
}

const section = (heading: HTMLElement, ...content: (HTMLElement | false | undefined)[]) =>
  h('section', { class: 'ui-chat__monitor-section' }, heading, ...content.filter((item): item is HTMLElement => !!item));

const chip = (text: string, modifier = '') => h('span', { class: 'ui-chat__chip' + (modifier && ' ui-chat__chip--' + modifier), text });

function contextNote(provider: Provider | undefined, context: AgentContext | undefined): string {
  if (context?.breakdown && context.used === undefined && !context.lastCompaction) return tr('No measured total is available yet.');
  if (!context || (context.used === undefined && !context.lastCompaction)) return tr('This engine does not record how much of the context the session uses.');
  if (context.used === undefined) return tr('The occupancy returns with the first reply after the compaction.');
  if (!context.limit) return tr('The window size comes from the BitBuddies status line. With another status line, only the occupancy is known.');
  if (provider === 'claude') return tr('The Claude Code transcript gives only the total. For the breakdown, type /context in the session.');
  return tr('The engine records only the total. The breakdown by category is not available.');
}

function categoryName(kind: ContextCategory): string {
  switch (kind) {
    case 'systemPrompt': return tr('System prompt');
    case 'systemTools': return tr('System tools');
    case 'mcpTools': return tr('MCP tools');
    case 'mcpInstructions': return tr('MCP server instructions');
    case 'customAgents': return tr('Custom agents');
    case 'memoryFiles': return tr('Memory files');
    case 'skills': return tr('Skills');
    case 'messages': return tr('Messages');
    case 'freeSpace': return tr('Free space');
    case 'compactionReserve': return tr('Compaction reserve');
  }
}

function breakdownSection(reading: ContextBreakdown): HTMLElement {
  const rows = reading.categories.map(({ kind, tokens: count }) =>
    h('div', {}, h('dt', { text: categoryName(kind) }), h('dd', { text: tokens(count) })));
  if (reading.compactionWindow !== undefined) rows.push(h('div', {},
    h('dt', { text: tr('Auto-compaction window') }), h('dd', { text: tokens(reading.compactionWindow) })));
  return h('div', { class: 'ui-chat__ctx-breakdown' },
    h('h4', { text: tr('Estimated tokens by category') }),
    h('p', { class: 'ui-chat__read', text: tr('Read from /context on {0}', [formatDateTime(reading.readAt)]) }),
    h('dl', {}, ...rows));
}

/** The Context section of the session panel: total, limit, warnings and the last compaction. */
export function contextSection(agent: AgentInfo): HTMLElement {
  const context = agent.context;
  const level = contextLevel(context);
  const share = contextShare(context);
  const used = context?.used;
  const breakdown = context?.breakdown;
  const heading = h('h3', {}, h('span', { text: tr('Context') }),
    breakdown ? chip(tr('Estimated detail'), 'partial')
      : used !== undefined ? chip(tr('Total only'), 'partial') : chip(tr('Unavailable')));
  const total = h('p', { class: 'ui-chat__ctx-total' }, h('strong', { text: used !== undefined ? tokens(used) : '—' }),
    ...(context?.limit ? [h('span', { text: '/ ' + tokens(context.limit) })] : []),
    ...(share !== undefined ? [h('span', { class: 'ui-chat__ctx-share', text: percent.format(share) })] : []));
  const meter = h('span', { class: 'ui-chat__ctx-meter' + (share === undefined ? ' is-unknown' : ''), style: share === undefined ? undefined : `--p:${(share * 100).toFixed(2)}%` },
    h('span', { class: 'ui-chat__ctx-fill' }));
  if (share !== undefined && context?.limit && used !== undefined) {
    Object.entries({ role: 'meter', 'aria-label': tr('Context occupancy'), 'aria-valuemin': '0',
      'aria-valuemax': String(context.limit), 'aria-valuenow': String(used) }).forEach(([name, value]) => meter.setAttribute(name, value));
  } else meter.setAttribute('aria-hidden', 'true');
  const banner = (level === 'near' || level === 'over') && h('div', { class: 'ui-chat__ctx-banner' },
    h('b', { text: '!', attrs: { 'aria-hidden': 'true' } }),
    h('span', {}, h('strong', { text: level === 'over' ? tr('Context almost full.') : tr('Context filling up.') }), ' ',
      level === 'over' ? tr('The engine will summarise the conversation soon to free space.')
        : tr('When it fills, the engine summarises the conversation to free space.')));
  const compaction = context?.lastCompaction;
  const counts = compaction?.before !== undefined && compaction.after !== undefined
    ? ` · ${tokens(compaction.before)} → ${tokens(compaction.after)}` : '';
  const last = compaction && h('p', { class: 'ui-chat__monitor-line ui-chat__monitor-line--wrap' },
    h('span', { text: tr('Last compaction') }), h('strong', { text: formatClock(compaction.at, false) + counts }));
  const node = section(heading, total, meter,
    !!context?.limit && h('p', { class: 'ui-chat__ctx-scale' }, h('span', { text: '0' }), h('span', { text: tokens(context.limit) })),
    banner, last,
    (!breakdown || used === undefined || !context?.limit) && h('p', { class: 'ui-chat__note', text: contextNote(providerOf(agent), context) }),
    !!context?.measuredAt && used !== undefined && h('p', { class: 'ui-chat__read', text: tr('Read at {0} · end of the last reply', [formatClock(context.measuredAt, false)]) }),
    !!breakdown && breakdownSection(breakdown));
  node.classList.add('ui-chat__context');
  node.dataset.level = level;
  node.tabIndex = -1;
  return node;
}

function originLabel(connector: ConnectorInfo): string {
  switch (connector.origin) {
    case 'user': return tr('Global');
    case 'local': return tr('This project only');
    case 'project': return tr('Project');
    case 'plugin': return connector.plugin ? tr('Plugin · {0}', [connector.plugin]) : tr('Plugin');
  }
}

function connectionLabel(state: ConnectorRuntime['state'] | 'configured'): string {
  switch (state) {
    case 'starting': return tr('Connecting…');
    case 'connected': return tr('Connected');
    case 'authenticationRequired': return tr('Authentication required');
    case 'failed': return tr('Failed');
    case 'disabled': return tr('Off');
    case 'configured': return tr('Configured');
  }
}

function connectorItem(name: string, connector?: ConnectorInfo, live?: ConnectorRuntime): HTMLElement {
  const state = live?.state ?? (connector?.enabled === false ? 'disabled' : 'configured');
  const facts = [connector?.transport?.toUpperCase(), live?.toolCount === undefined ? tr('tools unknown')
    : live.toolCount === 0 ? tr('No tools') : live.toolCount === 1 ? tr('1 tool') : tr('{0} tools', [live.toolCount])].filter(Boolean).join(' · ');
  const key = JSON.stringify([name, connector?.origin, connector?.file, connector?.plugin]);
  return h('li', {}, h('details', { class: 'ui-chat__conn', attrs: { 'data-state': state, 'data-connector': key } },
    h('summary', {},
      h('span', { class: 'ui-chat__conn-glyph', text: state === 'connected' ? '✓' : state === 'failed' ? '×' : state === 'disabled' ? '–' : '□', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-chat__conn-name', text: name, title: name }),
      h('span', { class: 'ui-chat__conn-state', text: connectionLabel(state) }),
      h('span', { class: 'ui-chat__conn-meta' }, chip(connector ? originLabel(connector) : tr('Session')), h('span', { text: facts }))),
    h('div', { class: 'ui-chat__conn-body' },
      ...(live?.tools?.length ? [h('ul', { class: 'ui-chat__conn-tools' }, ...live.tools.map(name => h('li', { text: name })))] : []),
      ...(!live?.tools?.length && live?.toolCount === undefined ? [h('p', { text: state === 'disabled'
        ? tr('Off: the agent does not use the tools of this connector.')
        : tr('The engine has not reported the tools for this connector.') })] : []),
      ...(live?.toolCount === 0 ? [h('p', { text: tr('No tools') })] : []),
      ...(connector ? [h('p', { text: tr('Declared in {0}.', [connector.file]) })] : []))));
}

/** Keep configuration-only rows distinct from a reading from this session's own engine. */
export function connectorsSection(reading: ConnectorReading | undefined): HTMLElement {
  const connectors = reading?.state === 'ready' ? reading.connectors : [];
  const actual = reading?.runtime;
  const live = new Map(actual?.servers.map(server => [server.name, server]));
  const counts = new Map<string, number>();
  for (const { name } of connectors) counts.set(name, (counts.get(name) ?? 0) + 1);
  const rows = connectors.map(connector => connectorItem(connector.name, connector, counts.get(connector.name) === 1 ? live.get(connector.name) : undefined));
  for (const [name, server] of live) if (counts.get(name) !== 1) rows.push(connectorItem(name, undefined, server));
  const heading = h('h3', {}, h('span', { text: tr('Connectors') }),
    ...(reading?.state === 'ready' ? [chip(actual ? tr('{0} read from session', [live.size])
      : connectors.length === 1 ? tr('1 configured') : tr('{0} configured', [connectors.length]))] : []));
  const status = !reading || reading.state === 'pending' ? tr('Reading the connectors…')
    : reading.state === 'unavailable' ? tr('The host helper has not reported the connectors yet.')
      : !rows.length ? tr('No connectors configured for this session.') : '';
  const node = section(heading,
    !!status && h('p', { class: 'ui-chat__note', text: status }),
    !!rows.length && h('p', { class: 'ui-chat__note', text: actual
      ? tr('Codex reported the connection states at {0}. Configured means there is no reading for that connector.', [formatClock(actual.readAt)])
      : tr('Shows what is configured. There is no connection reading for this session.') }),
    !!rows.length && h('ul', { class: 'ui-chat__conns' }, ...rows),
    h('p', { class: 'ui-chat__secret', text: tr('Keys, tokens, headers and environment variables stay in BitBuddies and never reach the browser.') }));
  node.classList.add('ui-chat__connectors');
  return node;
}

const DEMO: ConnectorReading = {
  state: 'ready',
  connectors: [
    { name: 'browser', transport: 'stdio', origin: 'user', file: '.claude.json', enabled: true },
    { name: 'issues', transport: 'http', origin: 'project', file: '.mcp.json', enabled: true },
    { name: 'design-files', transport: 'http', origin: 'local', file: '.claude.json', enabled: false },
  ],
};

/** Reads each session's connectors on demand and keeps them fresh while the panel shows them. */
export class ConnectorFeed {
  private readonly entries = new Map<string, { reading?: ConnectorReading; fetched: number; loading: boolean }>();

  constructor(private readonly changed: () => void, private readonly demo: () => boolean) {}

  read(agentId: string): ConnectorReading | undefined {
    if (this.demo()) return DEMO;
    const entry = this.entries.get(agentId) ?? { fetched: 0, loading: false };
    this.entries.set(agentId, entry);
    const fresh = entry.reading?.state === 'ready' ? 8_000 : 4_000;
    if (!entry.loading && Date.now() - entry.fetched >= fresh) {
      entry.loading = true;
      void fetch(`/api/agents/${encodeURIComponent(agentId)}/connectors`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
        .then(response => response.ok ? response.json() as Promise<ConnectorReading> : { state: 'unavailable', connectors: [] } as ConnectorReading)
        .then(reading => { entry.reading = reading; })
        .catch(() => { entry.reading = { state: 'unavailable', connectors: [] }; })
        .finally(() => { entry.loading = false; entry.fetched = Date.now(); this.changed(); });
    }
    return entry.reading;
  }
}
