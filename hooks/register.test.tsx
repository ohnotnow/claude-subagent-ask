import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'subagent-gate',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, bodyColumns: 100 },
} as const

const AGENT = { tool: 'Agent', description: 'a11y sweep', prompt: 'check every page' } as const

test('Deny refuses the call and tells the model to ask why', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('clock.after', () => new Promise(() => undefined))
  on('clock.every', () => new Promise(() => undefined))
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '' } }))
  on('tool.call', () => ({ result: 'ran' }))

  const call = $.tool.call(AGENT)
  const ui = await $.ui.mount(BAND as never)

  expect((await ui.find({ type: 'Text', text: /a11y sweep/ }))?.text).toContain('a11y sweep')
  const deny = await ui.find({ type: 'Button', text: /Deny/ })
  await ui.press({ key: deny?.key ?? '' })

  const result = await call
  expect(result.deny).toContain('ask the user why')
  await ui.unmount()
})

test('a web-fetch subagent runs without asking or notifying', async ($, on) => {
  let notified = false
  on('http.fetch', () => {
    notified = true
    return { value: { status: 200, ok: true, headers: {}, text: '' } }
  })
  on('clock.now', () => ({ value: 1000 }))
  on('clock.after', () => new Promise(() => undefined))
  on('clock.every', () => new Promise(() => undefined))
  on('tool.call', () => ({ result: 'ran' }))

  const result = await $.tool.call({ ...AGENT, subagent_type: 'web-fetch' })
  expect(result.deny).toBeUndefined()
  expect(notified).toBe(false)
})

test('no answer before the timer runs out lets the call through', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => new Promise(() => undefined))
  on('http.fetch', () => ({ value: { status: 200, ok: true, headers: {}, text: '' } }))
  on('tool.call', () => ({ result: 'ran' }))

  const result = await $.tool.call(AGENT)
  expect(result.deny).toBeUndefined()
})
