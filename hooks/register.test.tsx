import { expect, test } from 'claude-code/testing'

const AGENT = {
  tool: 'Agent',
  description: 'a11y sweep',
  prompt: 'check every page',
  tool_use_id: 'toolu_01abc',
} as const

const PANE = {
  plugin: 'subagent-gate',
  component: 'Pane',
  requestId: 'subagent-gate-toolu_01abc',
  surface: 'terminal',
  props: {
    title: 'Subagent waiting',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

// Stands in for the engine's pane: `ui.open` with `wait` resolves when
// `ui.close` is called, carrying the close's value.
const fakePane = (on: Parameters<Parameters<typeof test>[1]>[1]) => {
  let closeWith: ((value: unknown) => void) | undefined
  let early: { value: unknown } | undefined
  on('ui.open', () =>
    new Promise(resolve => {
      closeWith = value => resolve({ value: { isPlaced: true, origin: { kind: 'plugin' }, value } })
      if (early) closeWith(early.value)
    }),
  )
  on('ui.close', (_, e) => {
    if (closeWith) closeWith(e.value)
    else early = { value: e.value }
    return { value: undefined }
  })
}

const quiet = (on: Parameters<Parameters<typeof test>[1]>[1]) => {
  on('clock.now', () => ({ value: 1000 }))
  on('clock.every', () => new Promise(() => undefined))
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '' } }))
  on('tool.call', () => ({ result: 'ran' }))
}

test('Deny refuses the call and tells the model to ask why', async ($, on) => {
  quiet(on)
  fakePane(on)
  on('clock.after', () => new Promise(() => undefined))

  const call = $.tool.call(AGENT)
  const ui = await $.ui.mount(PANE as never)

  expect((await ui.find({ type: 'Text', text: /a11y sweep/ }))?.text).toContain('a11y sweep')
  await ui.press({ key: 'deny' })

  const result = await call
  expect(result.deny).toContain('ask the user why')
  await ui.unmount()
})

test('Allow lets the call through', async ($, on) => {
  quiet(on)
  fakePane(on)
  on('clock.after', () => new Promise(() => undefined))

  const call = $.tool.call(AGENT)
  const ui = await $.ui.mount(PANE as never)
  await ui.press({ key: 'allow' })

  const result = await call
  expect(result.deny).toBeUndefined()
  expect(result.result).toBe('ran')
  await ui.unmount()
})

test('a web-fetch subagent runs without asking or notifying', async ($, on) => {
  let notified = false
  let opened = false
  on('http.fetch', () => {
    notified = true
    return { value: { status: 200, ok: true, headers: {}, text: '' } }
  })
  on('ui.open', () => {
    opened = true
    return { value: { isPlaced: true } }
  })
  on('tool.call', () => ({ result: 'ran' }))

  const result = await $.tool.call({ ...AGENT, subagent_type: 'web-fetch' })
  expect(result.deny).toBeUndefined()
  expect(notified).toBe(false)
  expect(opened).toBe(false)
})

test('no answer before the timer runs out lets the call through', async ($, on) => {
  quiet(on)
  fakePane(on)
  on('clock.after', () => ({ value: undefined }))

  const result = await $.tool.call(AGENT)
  expect(result.deny).toBeUndefined()
  expect(result.result).toBe('ran')
})

test('with nowhere to show the pane, the call runs', async ($, on) => {
  quiet(on)
  on('clock.after', () => new Promise(() => undefined))
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'terminal 100 columns, needs 144' } }))
  on('ui.close', () => ({ value: undefined }))

  const result = await $.tool.call(AGENT)
  expect(result.deny).toBeUndefined()
})
