import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { MAX_REASON, ackBody, inboxBody, parseInbox, portOf, reasonText, skillCommands, skillInput } from '../hooks/register'

const foreground = { cwd: '/repo/bluebird', surface: 'terminal', isInteractive: true } as const
const headless = { cwd: foreground.cwd, surface: null, isInteractive: false } as const
const blank = { messages: [] }
type Entry = { id: string; text?: unknown; settings?: unknown }
type ServerReply = { payload?: unknown; status?: number; delay?: number; refuse?: boolean }
type HttpEvent = { url: URL; method?: string; headers?: unknown; payload: Record<string, unknown> }
const send = (...messages: Entry[]): ServerReply => ({ payload: { messages } })

function simulator(on: On, options: { visible?: boolean; env?: Record<string, string> } = {}) {
  const clock = mock.clock(on, { now: 1_798_934_401_000 })
  const requests: HttpEvent[] = []
  const prompts: Array<{ text: string; origin: unknown }> = []
  const deliveryRules = new Map<string, { delay?: number; drop?: string; fail?: string }>()
  const mailbox: ServerReply[] = []
  const receipts: ServerReply[] = []
  mock.env(on, options.env ?? { HOME: '/home/river', CLAUDE_CONFIG_DIR: '~/.claude-night', BITBUDDIES_PORT: '4994' })
  on('session.start', (_$, event) => ({ cwd: event.cwd }))
  on('session.id', () => ({ value: 'testing-session' }))
  on('session.surfaces', () => ({ value: options.visible === false ? [] : ['terminal'] }))
  on('prompt.submit', async (_$, event) => {
    const { text, origin } = event
    prompts.push({ text, origin })
    const rule = deliveryRules.get(text)
    if (rule?.delay) await clock.sleep(rule.delay)
    if (rule?.fail) throw new Error(rule.fail)
    return rule?.drop ? { drop: rule.drop } : { text }
  })
  on('http.fetch', async (_$, event) => {
    const url = new URL(event.url)
    requests.push({ url, method: event.init?.method, headers: event.init?.headers, payload: JSON.parse(event.init?.body ?? '{}') })
    const reply = (url.pathname.endsWith('/ack') ? receipts : mailbox).shift() ?? {}
    if (reply.delay) await clock.sleep(reply.delay)
    if (reply.refuse) return { deny: 'No office server listening.' }
    const status = reply.status ?? 200
    return { value: {
      status, ok: status >= 200 && status < 300,
      headers: { 'content-type': 'application/json' }, text: JSON.stringify(reply.payload ?? blank),
    } }
  })
  return {
    clock, prompts, mailbox, receipts, deliveryRules, requests,
    inbox: () => requests.filter(edge => !edge.url.pathname.endsWith('/ack')),
    ack: () => requests.filter(edge => edge.url.pathname.endsWith('/ack')),
  }
}

test('polls the loopback inbox with the active profile and acknowledges one ordered batch', async ($, on) => {
  const office = simulator(on)
  office.mailbox.push(send(), send({ id: 'm7', text: 'Run the unit tests\nthen report.' }, { id: 'm8', text: 'Keep my changes.' }))
  await $.session.start(foreground)
  await office.clock.advance(1_999)
  expect(office.requests).toHaveLength(0)
  await office.clock.advance(1)
  expect(office.inbox()[0]).toMatchObject({
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    payload: { session: 'testing-session', account: '.claude-night' },
  })
  expect(office.inbox()[0]?.url.href).toBe('http://127.0.0.1:4994/api/mod/inbox')
  expect(office.ack()).toHaveLength(0)
  await office.clock.advance(2_000)
  expect(office.prompts.map(item => item.text)).toEqual(['Run the unit tests\nthen report.', 'Keep my changes.'])
  expect(office.prompts.map(item => item.origin)).toEqual(Array(2).fill({ kind: 'plugin', name: 'bitbuddies-messages', asUser: true }))
  expect(office.ack()[0]?.payload).toEqual({ session: 'testing-session', results: [{ id: 'm7', ok: true }, { id: 'm8', ok: true }] })
})

test('reports per-message outcomes and leaves entries without a usable id unsubmitted', async ($, on) => {
  const office = simulator(on)
  office.mailbox.push({ payload: { messages: [
    { id: 'blank', text: ' \t ' }, { id: 'numeric', text: 17 }, { text: 'no id' },
    { id: 'rejected', text: 'Do not accept' }, { id: 'error', text: 'Session fails' }, { id: 'safe', text: 'Open notes' },
  ] } })
  office.deliveryRules.set('Do not accept', { drop: 'Needs review\nfirst' })
  office.deliveryRules.set('Session fails', { fail: 'Session closed.' })
  await $.session.start(foreground)
  await office.clock.advance(2_000)
  expect(office.prompts.map(({ text }) => text)).toEqual(['Do not accept', 'Session fails', 'Open notes'])
  expect(office.ack().map(({ payload }) => payload.results)).toEqual([[
    { id: 'blank', ok: false, error: 'empty message' },
    { id: 'numeric', ok: false, error: 'empty message' },
    { id: 'rejected', ok: false, error: 'Needs review first' },
    { id: 'error', ok: false, error: expect.stringMatching(/\S/) },
    { id: 'safe', ok: true },
  ]])
})

test('keeps in-flight ids pending when a session is slow and retries an unconfirmed receipt', async ($, on) => {
  const office = simulator(on)
  const batch = send({ id: 'long', text: 'Busy prompt' }, { id: 'short', text: 'Short prompt' })
  office.mailbox.push(batch, batch, send({ id: 'long', text: 'Busy prompt' }), send())
  office.receipts.push({ delay: 32_000 }, {})
  office.deliveryRules.set('Busy prompt', { delay: 10_000, drop: 'Not now' })
  await $.session.start(foreground)
  await office.clock.advance(5_000)
  expect(office.inbox()).toHaveLength(1)
  expect(office.ack()).toHaveLength(1)
  await office.clock.advance(4_000)
  expect(office.inbox().some(({ payload }) => JSON.stringify(payload.pending) === '["long","short"]')).toBe(true)
  expect(office.prompts).toHaveLength(2)
  await office.clock.advance(6_000)
  const results = office.ack().flatMap(({ payload }) => payload.results)
  expect(results).toContainEqual({ id: 'short', ok: true })
  expect(results).toContainEqual({ id: 'long', ok: false, error: 'Not now' })
  expect(office.prompts).toHaveLength(2)
})

test('retries the result after a disconnected acknowledgment without resending the prompt', async ($, on) => {
  const office = simulator(on)
  office.mailbox.push(send({ id: 'retry', text: 'Retry the receipt only' }))
  office.receipts.push({ refuse: true })
  await $.session.start(foreground)
  await office.clock.advance(4_000)
  expect(office.inbox().at(-1)?.payload.pending).toEqual(['retry'])
  expect(office.ack().map(({ payload }) => payload.results)).toEqual(Array(2).fill([{ id: 'retry', ok: true }]))
  expect(office.prompts).toHaveLength(1)
})

test('backs off after bad responses and a deadline, then schedules the normal poll after recovery', async ($, on) => {
  const office = simulator(on)
  office.mailbox.push({ status: 403 }, { status: 404 }, { delay: 100_000 }, send())
  await $.session.start(foreground)
  const epochs = [2_000, 32_000, 62_000, 92_000, 94_000]
  let at = 0
  for (const [index, next] of epochs.entries()) {
    await office.clock.advance(next - at - 1)
    expect(office.inbox()).toHaveLength(index)
    await office.clock.advance(1)
    expect(office.inbox()).toHaveLength(index + 1)
    at = next
  }
  expect(office.ack()).toHaveLength(0)
})

test('avoids polling a headless command line session', async ($, on) => {
  const office = simulator(on, { visible: false })
  await $.session.start(headless)
  await office.clock.advance(8_000)
  expect(office.requests).toHaveLength(0)
})

test('keeps polling for Claude desktop even before it opens a visible terminal', async ($, on) => {
  const office = simulator(on, { visible: false, env: { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' } })
  await $.session.start(headless)
  await office.clock.advance(2_000)
  expect(office.inbox()[0]?.url.port).toBe('4747')
  expect(office.inbox()[0]?.payload).toEqual({ session: 'testing-session' })
})

test('rejects invalid envelopes, bounds diagnostic text and omits optional request fields', () => {
  expect(portOf('65536')).toBe(4747)
  expect(portOf('4811')).toBe(4811)
  expect(parseInbox('null')).toBeUndefined()
  expect(parseInbox('{"messages":[null,{"text":"no"},{"id":"x","text":false}]}')).toEqual([{ id: 'x', text: '' }])
  expect(reasonText(new Error('try\nagain\x00later'), 'fallback')).toBe('try again later')
  expect(reasonText(' \t ', 'fallback')).toBe('fallback')
  expect(reasonText('x'.repeat(MAX_REASON + 1), 'fallback')).toEqual('x'.repeat(MAX_REASON - 1) + '…')
  expect(JSON.parse(inboxBody('x', undefined, []))).toEqual({ session: 'x' })
  expect(JSON.parse(ackBody('x', [{ id: 'y', ok: false }]))).toEqual({ session: 'x', results: [{ id: 'y', ok: false }] })
})

test('only dispatches installed skill commands and preserves namespaced names and arguments', () => {
  const skills = skillCommands([
    { name: 'compact', source: 'builtin', description: 'Compact session' },
    { name: 'my-plugin:review', source: 'plugin', description: 'Review changes', plugin: 'my-plugin' },
  ])
  expect(JSON.parse(inboxBody('one', '.claude', [], skills)).skills).toEqual([
    { name: 'my-plugin:review', description: 'Review changes', plugin: 'my-plugin' },
  ])
  expect(skillInput('/my-plugin:review one\ntwo', skills)).toEqual({ command: 'my-plugin:review', args: 'one\ntwo' })
  expect(skillInput('/compact', skills)).toBeUndefined()
  expect(skillInput('Mention /my-plugin:review', skills)).toBeUndefined()
  expect(skillInput('/my-plugin:review/subdir', skills)).toBeUndefined()
})

test('advertises the session catalog and delivers a skill through the native command API', async ($, on) => {
  const office = simulator(on)
  const runs: string[] = []
  on('command.list', () => ({ value: [{ name: 'review', source: 'user', description: 'Review changes' }] }))
  on('command.run', { command: 'review' }, (_$, event) => {
    runs.push(event.args)
    return { text: 'Skill invoked' }
  })
  office.mailbox.push(send({ id: 'skill-message', text: '/review current diff' }))
  await $.session.start(foreground)
  await office.clock.advance(2_000)
  expect(office.inbox()[0]?.payload.skills).toEqual([{ name: 'review', description: 'Review changes' }])
  expect(runs).toEqual(['current diff'])
  expect(office.prompts).toEqual([])
  expect(office.ack()[0]?.payload.results).toEqual([{ id: 'skill-message', ok: true }])
})

test('exposes and invokes skills in a background job without an attached surface', async ($, on) => {
  const office = simulator(on, { visible: false, env: { CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SESSION_KIND: 'bg' } })
  const runs: string[] = []
  on('command.list', () => ({ value: [{ name: 'review', source: 'user', description: 'Review changes' }] }))
  on('command.run', { command: 'review' }, (_$, event) => {
    runs.push(event.args)
    return { text: 'Skill invoked' }
  })
  office.mailbox.push(send({ id: 'bg-skill', text: '/review current diff' }))
  await $.session.start(headless)
  await office.clock.advance(2_000)
  expect(office.inbox()[0]?.payload.skills).toEqual([{ name: 'review', description: 'Review changes' }])
  expect(runs).toEqual(['current diff'])
  expect(office.ack()[0]?.payload.results).toEqual([{ id: 'bg-skill', ok: true }])
})

test('applies validated model and effort settings before submitting a prompt', async ($, on) => {
  const office = simulator(on)
  const commands: Array<{ command: string; args: string }> = []
  on('command.run', { command: 'model' }, (_$, event) => {
    commands.push({ command: 'model', args: event.args })
    return { text: 'Model updated' }
  })
  on('command.run', { command: 'effort' }, (_$, event) => {
    commands.push({ command: 'effort', args: event.args })
    return { text: 'Effort updated' }
  })
  office.mailbox.push(send({
    id: 'with-settings',
    text: 'Check this module.',
    settings: { model: 'sonnet', effort: 'high' },
  }))
  await $.session.start(foreground)
  await office.clock.advance(2_000)
  expect(commands).toEqual([
    { command: 'model', args: 'sonnet' },
    { command: 'effort', args: 'high' },
  ])
  expect(office.prompts.map(item => item.text)).toEqual(['Check this module.'])
  expect(office.ack()[0]?.payload.results).toEqual([{ id: 'with-settings', ok: true }])
  expect(parseInbox('{"messages":[{"id":"bad","text":"hi","settings":{"model":"--flag","effort":"ultra"}}]}')).toEqual([
    { id: 'bad', text: 'hi' },
  ])
})
