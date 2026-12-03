import type { EngineInterface, HttpResponse, Register, SessionRateLimit } from 'claude-code'

export const DEFAULT_PORT = 4747
export const POLL_MS = 5_000
export const OFFLINE_POLL_MS = 30_000
export const FETCH_TIMEOUT_MS = 2_000
export const MIN_REWRITE_MS = 10_000

// Paths are resolved inside the mod sandbox, which has no node:path.
export function normalizePath(value: string): string {
  const windows = /^[A-Za-z]:|^\\\\/.test(value)
  const path = windows ? value.replaceAll('\\', '/') : value
  const drive = path.match(/^[A-Za-z]:(?=\/|$)/)?.[0] ?? ''
  const tail = path.slice(drive.length)
  const slash = tail.startsWith('/') ? (windows && !drive && tail.startsWith('//') ? '//' : '/') : ''
  let skip = 0
  const reversed: string[] = []
  for (const part of tail.split('/').reverse()) {
    if (!part || part === '.') continue
    if (part === '..') skip++
    else if (skip) skip--
    else reversed.push(part)
  }
  if (!slash) while (skip-- > 0) reversed.push('..')
  return drive + slash + reversed.reverse().join('/') || '.'
}

function localPath(value: string | undefined, home: string | undefined, defaultPath: string): string | undefined {
  if (!value) return home ? normalizePath(home + '/' + defaultPath) : undefined
  return normalizePath(home && /^~(?:[\\/]|$)/.test(value) ? home + value.slice(1) : value)
}

export function configDirOf(config: string | undefined, home: string | undefined): string | undefined {
  return localPath(config?.split(',', 1)[0].trim(), home, '.claude')
}

export function accountIdOf(config: string): string | undefined {
  const last = config.match(/[^/]+(?=\/*$)/)?.[0]
  return last === '.' || last === '..' ? undefined : last
}

export function portOf(value: string | undefined): number {
  const port = parseInt(value ?? '', 10)
  return port >= 1 && port <= 65535 ? port : DEFAULT_PORT
}

export function usageDirOf(config: string | undefined, home: string | undefined): string | undefined {
  return localPath(config?.trim(), home, '.bitbuddies/usage')
}

export interface UsageWindow {
  utilization: number
  resets_at?: number
}

export interface UsageRecord {
  accountId: string
  configDir: string
  fetchedAt: number
  five_hour?: UsageWindow
  seven_day?: UsageWindow
  source: 'mod'
}

export function windowOf(limit: SessionRateLimit | undefined): UsageWindow | undefined {
  if (!limit || !Number.isFinite(limit.percentUsed)) return undefined
  const percent = limit.percentUsed as number
  const utilization = percent > 100 ? 100 : percent < 0 ? 0 : percent
  const reset = typeof limit.resetsAt === 'string' ? Date.parse(limit.resetsAt) : NaN
  return Number.isNaN(reset) ? { utilization } : { utilization, resets_at: Math.round(reset / 1000) }
}

export function usageRecord(limits: readonly SessionRateLimit[], profile: string, fetchedAt: number): UsageRecord | undefined {
  const accountId = accountIdOf(profile)
  if (!accountId) return undefined
  const windows = Object.fromEntries((['five_hour', 'seven_day'] as const).flatMap(kind => {
    const data = windowOf(limits.find(limit => limit.kind === kind))
    return data ? [[kind, data]] : []
  }))
  if (Object.keys(windows).length === 0) return undefined
  return { accountId, configDir: profile, fetchedAt, ...windows, source: 'mod' }
}

export interface WaitingAgent {
  id: string
  name: string
  room: string
  account: string
  waitingFor: string
  since?: number
  answerable: boolean
}

export interface Summary {
  version: string
  agents: number
  working: number
  waiting: WaitingAgent[]
}

const asObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

function label(raw: unknown, fallback = ''): string {
  return typeof raw === 'string' && raw.trim() ? raw.replace(/[\x00-\x1f\x7f]+/g, ' ').trim() : fallback
}

const population = (raw: unknown): number =>
  typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0

export function parseSummary(body: string): Summary | undefined {
  try {
    const { waiting, version, agents, working } = asObject(JSON.parse(body))
    if (!Array.isArray(waiting)) return undefined
    const list = waiting.flatMap(entry => {
      const row = asObject(entry)
      const name = label(row.name)
      if (!name) return []
      const since = row.since
      return [{
        id: label(row.id, name), name, room: label(row.room, '?'), account: label(row.account),
        waitingFor: label(row.waitingFor, 'answer in the terminal'),
        answerable: row.answerable === true,
        ...(typeof since === 'number' && Number.isFinite(since) ? { since } : {}),
      }]
    })
    return { agents: population(agents), working: population(working), version: label(version, '?'), waiting: list }
  } catch {
    return undefined
  }
}

const inRoom = (agent: WaitingAgent) => agent.name + ' (' + agent.room + ')'

export function statusText(waiting: readonly WaitingAgent[]): string | undefined {
  const count = waiting.length
  if (count === 0) return undefined
  if (count === 1) return '🏢 ' + waiting[0].name + ' needs you in ' + waiting[0].room
  const visible = waiting.slice(0, 3).map(inRoom).join(', ')
  return '🏢 ' + count + ' need you: ' + visible + (count > 3 ? ' and ' + (count - 3) + ' more' : '')
}

export function summaryText(summary: Summary, url: string): string {
  const { agents, working, waiting, version } = summary
  const counts = [
    agents + (agents === 1 ? ' agent' : ' agents'),
    working + ' working',
    waiting.length === 0 ? 'nobody needs you' : waiting.length + (waiting.length === 1 ? ' needs you' : ' need you'),
  ]
  const detail = waiting.map(agent =>
    '✋ ' + inRoom(agent) + ': ' + agent.waitingFor + (agent.answerable ? ' · can answer from the office' : ''))
  return ['BitBuddies ' + version + ' at ' + url, counts.join(' · '), ...detail].join('\n')
}

export const offlineText = (url: string): string =>
  'BitBuddies did not respond at ' + url + '. Run npm run docker:up in the BitBuddies folder.'

export const outdatedText = (url: string): string =>
  'BitBuddies at ' + url + ' uses a version without the mod route. To update, run git pull and npm run docker:up in the BitBuddies folder.'

type Settings = { port: number; profile?: string; usage?: string }
let settings: Promise<Settings> | undefined

function configure($: EngineInterface): Promise<Settings> {
  if (!settings) settings = readSettings($).catch(error => {
    settings = undefined
    throw error
  })
  return settings
}

async function readSettings($: EngineInterface): Promise<Settings> {
  const home = (await $.env.get('HOME'))?.trim() || (await $.env.get('USERPROFILE'))?.trim() || undefined
  const [profile, usage, port] = await Promise.all([
    $.env.get('CLAUDE_CONFIG_DIR'), $.env.get('BITBUDDIES_USAGE_DIR'), $.env.get('BITBUDDIES_PORT'),
  ])
  return { profile: configDirOf(profile, home), usage: usageDirOf(usage, home), port: portOf(port) }
}

let committed: { at: number; snapshot: string } | undefined
let writes = Promise.resolve()

function updateUsage($: EngineInterface, limits: readonly SessionRateLimit[]): Promise<void> {
  if (limits.length === 0) return Promise.resolve()
  const operation = writes.then(async () => {
    const { profile, usage } = await configure($)
    if (!profile || !usage) return
    const at = await $.clock.now()
    const record = usageRecord(limits, profile, at)
    if (!record) return
    const file = usage + '/' + record.accountId + '.json'
    const snapshot = JSON.stringify([file, record.configDir, record.five_hour, record.seven_day])
    const elapsed = committed ? at - committed.at : Infinity
    if (committed?.snapshot === snapshot && elapsed >= 0 && elapsed < MIN_REWRITE_MS) return
    await $.fs.write(file, JSON.stringify(record) + '\n')
    committed = { at, snapshot }
  })
  writes = operation.catch(() => {})
  return operation
}

type CheckedSummary = Summary | 'unavailable' | 'outdated'
async function checkOffice($: EngineInterface, port: number, params?: URLSearchParams): Promise<CheckedSummary> {
  const address = 'http://127.0.0.1:' + port + '/api/mod/summary' + (params ? '?' + params.toString() : '')
  let alarm: { cancel(): void } | undefined
  const empty = new Promise<undefined>(done => {
    alarm = $.clock.after(FETCH_TIMEOUT_MS, () => done(undefined))
  })
  try {
    const reply: HttpResponse | undefined = await Promise.race([
      $.http.fetch(address, { headers: { accept: 'application/json' } }), empty,
    ])
    if (reply?.ok) return parseSummary(reply.text) ?? 'unavailable'
    if (reply?.status === 404 && /unknown route|rota desconhecida/.test(reply.text)) return 'outdated'
  } catch {
    return 'unavailable'
  } finally {
    alarm?.cancel()
  }
  return 'unavailable'
}

let rendered: string | undefined | null = null
let ticker: { delay: number; cancel(): void } | undefined
let activePoll: Promise<void> | undefined

function attention($: EngineInterface, next: string | undefined): void {
  if (rendered !== next) {
    $.ui.status(next)
    rendered = next
  }
}

function watch($: EngineInterface, delay: number): void {
  if (ticker?.delay === delay) return
  ticker?.cancel()
  const job = $.clock.every(delay, () => {
    if (!activePoll) activePoll = checkAttention($).catch(() => {}).finally(() => { activePoll = undefined })
  })
  ticker = { delay, cancel: () => job.cancel() }
}

async function checkAttention($: EngineInterface): Promise<void> {
  if ((await $.session.surfaces()).length === 0) {
    attention($, undefined)
    return
  }
  const { port, profile } = await configure($)
  const params = new URLSearchParams()
  const account = profile && accountIdOf(profile)
  if (account) params.append('account', account)
  params.append('session', await $.session.id())
  const summary = await checkOffice($, port, params)
  watch($, typeof summary === 'string' ? OFFLINE_POLL_MS : POLL_MS)
  attention($, typeof summary === 'string' ? undefined : statusText(summary.waiting))
}

async function readCommand($: EngineInterface): Promise<string> {
  let port = DEFAULT_PORT
  try {
    port = (await configure($)).port
    const url = 'http://localhost:' + port
    const result = await checkOffice($, port)
    if (result === 'outdated') return outdatedText(url)
    if (result !== 'unavailable') return summaryText(result, url)
  } catch {
    // The local office is an optional companion.
  }
  return offlineText('http://localhost:' + port)
}

export const register: Register = on => {
  on('session.start', async ($, event, next) => {
    try {
      await $.command.register({ name: 'bitbuddies', description: 'Show agent counts, who is working, and who needs attention.' })
    } catch { /* Continue without the slash command. */ }
    try {
      const { rateLimits } = await $.session.usage()
      await updateUsage($, rateLimits)
    } catch {
      // A missing usage sample must not block startup.
    }
    try { watch($, POLL_MS) } catch { /* Continue without the status line. */ }
    return next(event)
  })
  on('session.measure', async ($, event, next) => {
    await updateUsage($, event.rateLimits).catch(() => {})
    return next(event)
  })
  on('command.run', { command: 'bitbuddies' }, async $ => ({ text: await readCommand($) }))
}
