import type { CommandRunInput, On, SessionRateLimit } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { accountIdOf, configDirOf, normalizePath, parseSummary, usageDirOf, windowOf } from '../hooks/register'

const start = { cwd: '/repo/orchard', surface: 'terminal', isInteractive: true } as const
const command: CommandRunInput = {
  command: 'bitbuddies', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 },
}
const t0 = 1_798_934_400_000
const quota: SessionRateLimit[] = [
  { kind: 'five_hour', percentUsed: 29, resetsAt: '2027-01-03T08:00:00Z' },
  { kind: 'seven_day', percentUsed: 53.75, resetsAt: '2027-01-05T00:00:00Z' },
  { kind: 'spend_limit', percentUsed: 4 },
]
const context = { window: 200_000, tokens: 4_000, percent: 2 }

type Response = { status: number; body: unknown; stall?: number }
function harness(on: On, options: {
  surface?: 'terminal' | 'desktop' | 'headless'
  env?: Record<string, string>
  limits?: SessionRateLimit[]
  refuseWrites?: boolean
} = {}) {
  const clock = mock.clock(on, { now: t0 })
  const usage: Array<{ path: string; data: Record<string, unknown> }> = []
  const lines: Array<string | undefined> = []
  const urls: URL[] = []
  const commands = new Set<string>()
  let reply: Response | undefined
  mock.env(on, options.env ?? { HOME: '/home/river', CLAUDE_CONFIG_DIR: '~/.claude-night', BITBUDDIES_PORT: '4994' })
  on('session.start', (_$, event) => ({ cwd: event.cwd }))
  on('session.measure', (_$, event) => ({ changed: event.changed }))
  on('session.usage', () => ({ value: { context, rateLimits: options.limits ?? quota } }))
  on('session.id', () => ({ value: 'sample-branch' }))
  on('session.surfaces', () => ({ value: options.surface === 'headless' ? [] : [options.surface ?? 'terminal'] }))
  on('command.register', (_$, event) => {
    commands.add(event.name)
    return { value: undefined }
  })
  on('fs.write', (_$, event) => {
    if (options.refuseWrites) return { deny: 'Read-only profile.' }
    const path = event.path.replaceAll('\\', '/')
    usage.push({ path, data: JSON.parse(event.text) })
    return { value: undefined }
  })
  on('ui.status', (_$, event) => {
    lines.push(event.text)
    return { value: undefined }
  })
  on('http.fetch', async (_$, event) => {
    urls.push(new URL(event.url))
    const result = reply
    if (!result) return { deny: 'Office is offline.' }
    if (result.stall) await clock.sleep(result.stall)
    return { value: {
      status: result.status, ok: result.status >= 200 && result.status < 300,
      headers: { 'content-type': 'application/json' }, text: JSON.stringify(result.body),
    } }
  })
  return { clock, usage, lines, urls, commands, respond: (next?: Response) => { reply = next } }
}

function needsHelp(name: string) {
  return { id: name.toLowerCase(), name, room: 'ledger', account: '.claude-night', waitingFor: 'review', answerable: true }
}
const report = (...names: string[]) => ({ version: '4.2.0', agents: 8, working: 2, waiting: names.map(needsHelp) })

test('records supported subscription windows with the resolved profile and the sampling clock', async ($, on) => {
  const { usage, commands } = harness(on)
  await $.session.start(start)
  expect([...commands]).toEqual(['bitbuddies'])
  expect(usage).toHaveLength(1)
  expect(usage[0]?.path.endsWith('/home/river/.bitbuddies/usage/.claude-night.json')).toBe(true)
  expect(usage[0]?.data).toEqual({
    accountId: '.claude-night', configDir: '/home/river/.claude-night', fetchedAt: t0, source: 'mod',
    five_hour: { utilization: 29, resets_at: Date.parse('2027-01-03T08:00:00Z') / 1000 },
    seven_day: { utilization: 53.75, resets_at: Date.parse('2027-01-05T00:00:00Z') / 1000 },
  })
})

test('coalesces repeated measurements while keeping a new quota reading immediately visible', async ($, on) => {
  const { clock, usage } = harness(on, { surface: 'headless', env: { HOME: '/home/pi', BITBUDDIES_USAGE_DIR: '~/usage' } })
  await $.session.start({ ...start, isInteractive: false })
  const measure = (rateLimits: SessionRateLimit[]) => $.session.measure({ context, rateLimits, changed: ['rateLimits'] })
  await clock.advance(4_000)
  await measure(quota)
  const revised = [{ ...quota[0]!, percentUsed: 91 }, quota[1]!]
  await measure(revised)
  await clock.advance(10_000)
  await measure(revised)
  expect(usage.map(item => item.data.fetchedAt)).toEqual([t0, t0 + 4_000, t0 + 14_000])
  expect(usage.map(item => item.path.split('/').slice(-2).join('/'))).toEqual(Array(3).fill('usage/.claude.json'))
  expect(usage[1]?.data.five_hour).toMatchObject({ utilization: 91 })
})

test('leaves the session and slash command usable when no quota exists or disk writes fail', async ($, on) => {
  const local = harness(on, { limits: [{ kind: 'spend_limit', percentUsed: 10 }], refuseWrites: true })
  expect(await $.session.start(start)).toMatchObject({ cwd: start.cwd })
  const result = await $.session.measure({ context, rateLimits: quota, changed: ['rateLimits'] })
  expect(result).toMatchObject({ changed: ['rateLimits'] })
  expect(local.usage).toHaveLength(0)
  expect([...local.commands]).toContain('bitbuddies')
})

test('polls visible sessions and updates the attention line only when its text changes', async ($, on) => {
  const local = harness(on)
  const attended = report('Tess', 'Lin', 'Alba', 'Kai', 'Beck')
  local.respond({ status: 200, body: attended })
  await $.session.start(start)
  await local.clock.advance(15_000)
  expect(local.urls.map(x => x.pathname)).toEqual(Array(3).fill('/api/mod/summary'))
  expect([...local.urls[0]!.searchParams]).toEqual([['account', '.claude-night'], ['session', 'sample-branch']])
  expect(local.lines).toEqual(['🏢 5 need you: Tess (ledger), Lin (ledger), Alba (ledger) and 2 more'])
  local.respond({ status: 200, body: report('Sol') })
  await local.clock.advance(5_000)
  expect(local.lines.at(-1)).toBe('🏢 Sol needs you in ledger')
})

test('clears a stale status after the request deadline and resumes after the offline interval', async ($, on) => {
  const local = harness(on, { surface: 'desktop' })
  local.respond({ status: 200, body: report('Hana') })
  await $.session.start({ ...start, surface: 'desktop' })
  await local.clock.advance(5_000)
  local.respond({ status: 200, body: report(), stall: 100_000 })
  await local.clock.advance(7_000)
  expect(local.lines).toEqual(['🏢 Hana needs you in ledger', undefined])
  local.respond({ status: 200, body: report('Rui') })
  await local.clock.advance(29_999)
  expect(local.urls).toHaveLength(2)
  await local.clock.advance(1)
  expect(local.lines.at(-1)).toBe('🏢 Rui needs you in ledger')
})

test('does not send a summary poll for an offscreen CLI session', async ($, on) => {
  const local = harness(on, { surface: 'headless' })
  await $.session.start({ ...start, surface: null, isInteractive: false })
  await local.clock.advance(35_000)
  expect(local.urls).toHaveLength(0)
  expect(local.lines).toEqual([undefined])
})

test('identifies reachable, old and stopped office servers in the slash command', async ($, on) => {
  const local = harness(on, { env: {} })
  local.respond({ status: 200, body: report('Uma') })
  const online = await $.command.run(command)
  expect(online.text).toContain('BitBuddies 4.2.0 at http://localhost:4747')
  expect(online.text).toContain('8 agents · 2 working · 1 needs you')
  expect(online.text).toContain('Uma (ledger): review · can answer from the office')
  local.respond({ status: 200, body: report() })
  expect((await $.command.run(command)).text).toContain('nobody needs you')
  local.respond({ status: 404, body: { error: 'unknown route' } })
  expect((await $.command.run(command)).text).toContain('version without the mod route')
  local.respond()
  expect((await $.command.run(command)).text).toContain('npm run docker:up')
})

test('handles profile paths on POSIX, drive-letter and network paths without assuming a host OS', () => {
  expect(configDirOf('~/.claude-release', '/home/sam')).toBe('/home/sam/.claude-release')
  expect(configDirOf(undefined, 'E:\\profiles\\ren')).toBe('E:/profiles/ren/.claude')
  expect(accountIdOf(normalizePath('E:\\profiles\\ren\\.claude-release\\'))).toBe('.claude-release')
  expect(normalizePath('\\\\orion\\repos\\alpha\\..\\beta')).toBe('//orion/repos/beta')
  expect(normalizePath('/opt/a\\b/../cache')).toBe('/opt/cache')
  expect(usageDirOf('~/cache', 'E:\\profiles\\ren')).toBe('E:/profiles/ren/cache')
})

test('accepts finite subscription readings and normalizes untrusted display labels', () => {
  expect(windowOf({ kind: 'five_hour', percentUsed: 110, resetsAt: '2027-01-03T08:00:00Z' })).toMatchObject({ utilization: 100 })
  expect(windowOf({ kind: 'seven_day', percentUsed: 2, resetsAt: 'whenever' })).toEqual({ utilization: 2 })
  expect(parseSummary('{"waiting":42}')).toBeUndefined()
  const data = parseSummary(JSON.stringify({ ...report(), waiting: [needsHelp('Jen\\nOps'.replace('\\n', '\n')), null] }))
  expect(data?.waiting[0]?.name).toBe('Jen Ops')
})
