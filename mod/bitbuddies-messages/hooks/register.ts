import type { CommandInfo, EngineInterface, HttpResponse, Register } from 'claude-code'

export const DEFAULT_PORT = 4747
export const POLL_MS = 2_000
export const OFFLINE_POLL_MS = 30_000
export const FETCH_TIMEOUT_MS = 2_000
export const SUBMIT_WAIT_MS = 2_000
export const MAX_REASON = 500
const CATALOG_MS = 10_000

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
  return localPath(config?.split(',', 1)[0]?.trim(), home, '.claude')
}

export function accountIdOf(config: string): string | undefined {
  const last = config.match(/[^/]+(?=\/*$)/)?.[0]
  return last === '.' || last === '..' ? undefined : last
}

export function portOf(value: string | undefined): number {
  const port = parseInt(value ?? '', 10)
  return port >= 1 && port <= 65535 ? port : DEFAULT_PORT
}

export interface InboxSettings {
  model?: string
  effort?: string
}

export interface InboxMessage {
  id: string
  text: string
  settings?: InboxSettings
}

export interface AckResult {
  id: string
  ok: boolean
  error?: string
}

type SkillCommand = Pick<CommandInfo, 'name' | 'description' | 'plugin'>

export const inboxBody = (session: string, account: string | undefined, waiting: string[] = [], skills?: SkillCommand[]): string =>
  JSON.stringify({ session, account, ...(waiting.length ? { pending: waiting } : {}), skills })

export const ackBody = (session: string, results: readonly AckResult[]): string =>
  JSON.stringify({ session, results })

const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i
const EFFORT_PATTERN = /^(?:low|medium|high|xhigh|max)$/i

function parseSettings(raw: unknown): InboxSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as { model?: unknown; effort?: unknown }
  const model = typeof source.model === 'string' && MODEL_PATTERN.test(source.model.trim()) ? source.model.trim() : undefined
  const effort = typeof source.effort === 'string' && EFFORT_PATTERN.test(source.effort.trim()) ? source.effort.trim().toLowerCase() : undefined
  return model || effort ? { ...(model ? { model } : {}), ...(effort ? { effort } : {}) } : undefined
}

export function parseInbox(raw: string): InboxMessage[] | undefined {
  try {
    const data = (JSON.parse(raw) as { messages?: unknown } | null)?.messages
    if (!Array.isArray(data)) return undefined
    return data.flatMap(entry => {
      if (typeof entry?.id !== 'string' || entry.id.length === 0) return []
      const settings = parseSettings(entry.settings)
      return [{ id: entry.id, text: typeof entry.text === 'string' ? entry.text : '', ...(settings ? { settings } : {}) }]
    })
  } catch {
    return undefined
  }
}

export function reasonText(value: unknown, fallback: string): string {
  const message = typeof value === 'string' ? value : (value as { message?: unknown } | undefined)?.message
  if (typeof message !== 'string') return fallback
  const lines = message.split(/[\s\x00-\x1f\x7f]+/).filter(Boolean).join(' ')
  if (lines.length <= MAX_REASON) return lines || fallback
  return lines.slice(0, MAX_REASON - 1) + '…'
}

type Address = { port: number; account?: string; unattended: boolean }
let address: Promise<Address> | undefined

function configure($: EngineInterface): Promise<Address> {
  if (!address) address = readAddress($).catch(error => {
    address = undefined
    throw error
  })
  return address
}

async function readAddress($: EngineInterface): Promise<Address> {
  const home = (await $.env.get('HOME'))?.trim() || (await $.env.get('USERPROFILE'))?.trim() || undefined
  const [config, port, entry, kind] = await Promise.all([
    $.env.get('CLAUDE_CONFIG_DIR'), $.env.get('BITBUDDIES_PORT'), $.env.get('CLAUDE_CODE_ENTRYPOINT'),
    $.env.get('CLAUDE_CODE_SESSION_KIND'),
  ])
  const profile = configDirOf(config, home)
  const unattended = entry?.trim() === 'claude-desktop' || kind?.trim() === 'bg'
  return { port: portOf(port), unattended, account: profile ? accountIdOf(profile) : undefined }
}

async function bounded<T>($: EngineInterface, delay: number, operation: Promise<T>): Promise<T | undefined> {
  let cancel: () => void = () => {}
  const deadline = new Promise<undefined>(done => {
    const alarm = $.clock.after(delay, () => done(undefined))
    cancel = () => alarm.cancel()
  })
  return Promise.race([operation, deadline]).finally(cancel)
}

async function post($: EngineInterface, port: number, endpoint: 'inbox' | 'inbox/ack', body: string): Promise<HttpResponse | undefined> {
  try {
    return await bounded($, FETCH_TIMEOUT_MS, $.http.fetch('http://127.0.0.1:' + port + '/api/mod/' + endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body,
    }))
  } catch {
    return undefined
  }
}

const bundledSkills = new Set(['doctor', 'verify', 'run', 'simplify', 'claude-api'])

export function skillCommands(commands: readonly CommandInfo[]): SkillCommand[] {
  return commands
    .filter(row => (row.source !== 'builtin' || bundledSkills.has(row.name)) && /^[\p{L}\p{N}_:.-]{1,120}$/u.test(row.name))
    .slice(0, 256)
    .map(({ name, description, plugin }) => ({ name, description: description.slice(0, 240), plugin: plugin?.slice(0, 120) }))
}

export function skillInput(text: string, skills: readonly SkillCommand[]): { command: string; args: string } | undefined {
  const match = /^\/([\p{L}\p{N}_:.-]+)(?:\s+([\s\S]*))?$/u.exec(text.trim());
  if (!match) return undefined
  const [, command, args = ''] = match
  return command && skills.some(skill => skill.name === command) ? { command, args } : undefined
}

async function deliver($: EngineInterface, message: InboxMessage, skills: readonly SkillCommand[]): Promise<AckResult> {
  const { id, text, settings } = message
  if (!text.trim()) return { id, ok: false, error: 'empty message' }
  try {
    if (settings?.model) {
      await $.command.run({ command: 'model', args: settings.model })
    }
    if (settings?.effort) {
      await $.command.run({ command: 'effort', args: settings.effort })
    }
    const skill = skillInput(text, skills)
    if (skill) {
      await $.command.run(skill)
      return { id, ok: true }
    }
    const receipt = await $.prompt.submit({ text, asUser: true })
    const reason = receipt?.drop
    return typeof reason === 'string'
      ? { id, ok: false, error: reasonText(reason, 'session hook refused message') }
      : { id, ok: true }
  } catch (error) {
    return { id, ok: false, error: reasonText(error, "the session didn't accept the message") }
  }
}

class Deliveries {
  // Reserve the message ID before submission. A timeout does not cancel the Claude operation.
  private readonly tickets = new Map<string, AckResult | null>()

  outstanding(): string[] {
    return Array.from(this.tickets.keys())
  }

  reserve(id: string): boolean {
    if (this.tickets.has(id)) return false
    this.tickets.set(id, null)
    return true
  }

  record(receipt: AckResult): void {
    this.tickets.set(receipt.id, receipt)
  }

  finished(): AckResult[] {
    return Array.from(this.tickets.values()).filter((value): value is AckResult => value !== null)
  }

  acknowledged(results: readonly AckResult[]): void {
    results.forEach(result => this.tickets.delete(result.id))
  }
}

const queue = new Deliveries()
let interval: { delay: number; stop(): void } | undefined
let current: Promise<void> | undefined
let catalog: { session: string; until: number; skills: SkillCommand[] } | undefined

function polling($: EngineInterface, delay: number): void {
  if (interval?.delay === delay) return
  interval?.stop()
  const timer = $.clock.every(delay, () => {
    if (current) return
    current = exchange($).catch(() => {}).finally(() => { current = undefined })
  })
  interval = { delay, stop: () => timer.cancel() }
}

async function exchange($: EngineInterface): Promise<void> {
  const { port, account, unattended } = await configure($)
  // An unattached background job is still a conversation. A one-shot print run is not.
  if (!unattended && (await $.session.surfaces()).length === 0) return
  const session = await $.session.id()
  const at = await $.clock.now()
  let published: SkillCommand[] | undefined
  if (catalog?.session !== session || at >= catalog.until) {
    const commands = await bounded($, FETCH_TIMEOUT_MS, Promise.resolve().then(() => $.command.list())).catch(() => undefined)
    if (commands) {
      published = skillCommands(commands)
      catalog = { session, until: at + CATALOG_MS, skills: published }
    }
  }
  const skills = catalog?.session === session ? catalog.skills : []
  const envelope = await post($, port, 'inbox', inboxBody(session, account, queue.outstanding(), published))
  const messages = envelope?.ok ? parseInbox(envelope.text) : undefined
  if (messages === undefined) {
    catalog = undefined
    polling($, OFFLINE_POLL_MS)
    return
  }
  polling($, POLL_MS)
  const submissions: Promise<void>[] = []
  for (const message of messages) {
    if (queue.reserve(message.id)) submissions.push(deliver($, message, skills).then(receipt => queue.record(receipt)))
  }
  if (submissions.length) await bounded($, SUBMIT_WAIT_MS, Promise.all(submissions))

  const results = queue.finished()
  if (results.length) {
    const receipt = await post($, port, 'inbox/ack', ackBody(session, results))
    if (receipt?.ok) queue.acknowledged(results)
  }
}

export const register: Register = on => {
  on('session.start', async ($, event, next) => {
    try { polling($, POLL_MS) } catch { /* Continue without forwarding office messages. */ }
    return next(event)
  })
}
