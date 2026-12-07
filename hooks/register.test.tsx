import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'subagent-gate',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, bodyColumns: 100 },
} as const

const AGENT = {
  tool: 'Agent',
  description: 'a11y sweep',
  prompt: 'check every page',
  tool_use_id: 'toolu_01abc',
} as const

// The engine beneath the mod. Each `sleep 1` waits until the test calls
// `wake()` (at once if `isAwake`), and each clock read moves time on by
// `step` milliseconds.
const engine = (on: On, step = 1000, isAwake = false) => {
  let t = 1000
  let wake = () => {}
  const awake = isAwake ? Promise.resolve() : new Promise<void>(resolve => (wake = resolve))
  const sleeps = { count: 0, wake: () => wake() }
  on('clock.now', () => ({ value: (t += step) }))
  on('process.run', async () => {
    sleeps.count += 1
    await awake
    return {
      value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '' } }))
  on('tool.call', () => ({ result: 'ran' }))
  return sleeps
}

test('Deny refuses the call and tells the model to ask why', async ($, on) => {
  const sleeps = engine(on)

  const call = $.tool.call(AGENT)
  const ui = await $.ui.mount(BAND as never)

  expect((await ui.find({ type: 'Text', text: /a11y sweep/ }))?.text).toContain('a11y sweep')
  await ui.press({ key: 'deny-toolu_01abc' })
  sleeps.wake()

  const result = await call
  expect(result.deny).toContain('ask the user why')
  await ui.unmount()
})

test('Allow lets the call through', async ($, on) => {
  const sleeps = engine(on)

  const call = $.tool.call(AGENT)
  const ui = await $.ui.mount(BAND as never)
  await ui.press({ key: 'allow-toolu_01abc' })
  sleeps.wake()

  const result = await call
  expect(result.deny).toBeUndefined()
  expect(result.result).toBe('ran')
  await ui.unmount()
})

test('no answer: the call waits out the five minutes, then runs', async ($, on) => {
  // Ten seconds a clock read: five minutes pass after about 30 sleeps.
  const sleeps = engine(on, 10_000, true)

  const result = await $.tool.call(AGENT)
  expect(result.deny).toBeUndefined()
  expect(result.result).toBe('ran')
  expect(sleeps.count).toBeGreaterThan(20)
})

test('a web-fetch subagent runs without asking or notifying', async ($, on) => {
  let notified = false
  on('http.fetch', () => {
    notified = true
    return { value: { status: 200, ok: true, headers: {}, text: '' } }
  })
  on('tool.call', () => ({ result: 'ran' }))

  const result = await $.tool.call({ ...AGENT, subagent_type: 'web-fetch' })
  expect(result.deny).toBeUndefined()
  expect(notified).toBe(false)
})
