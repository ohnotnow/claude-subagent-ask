import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Pending } from '../types'

const WAIT_MS = 5 * 60 * 1000
// Subagent types that run without asking: cheap lookups, not real work.
const ALWAYS_ALLOWED = new Set(['web-fetch', 'claude-code-guide'])
const NOTIFY_URL = 'http://127.0.0.1:8765/heythere'
const DENIED =
  'The user declined this subagent run. Do not retry it or find another way round it: ' +
  'stop and ask the user why, then carry on with what they say.'

// The answer is written here by the band's buttons, and read by the waiting hook.
const pending = atom({ plugin: 'subagent-gate', key: 'pending' } as const, [], {
  shape: 'pending-2',
})
const now = atom({ plugin: 'subagent-gate', key: 'now' } as const, 0)

const countdown = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export const register: Register = on => {
  on('tool.call', { tool: 'Agent' }, async ($, e, next) => {
    const agentType = e.subagent_type ?? 'general-purpose'
    if (ALWAYS_ALLOWED.has(agentType)) {
      return next(e)
    }
    const id = e.tool_use_id
    const started = await $.clock.now()
    const deadline = started + WAIT_MS

    await update($, now, () => started)
    await update($, pending, list => [
      ...list,
      { id, description: e.description, agentType, deadline },
    ])

    void $.http
      .fetch(NOTIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `Subagent waiting. ${agentType}: ${e.description}. Auto-allows in ${WAIT_MS / 60000} minutes.`,
        }),
        timeoutMs: 5000,
      })
      .catch(() => undefined)

    // A hook's own time is capped (10 to 40 seconds), and awaiting a plain
    // promise or a $.clock wait counts against it. Time spent waiting on other
    // $ calls doesn't (up to 20 minutes on tool.call), so the hook waits by
    // running `sleep 1` and checking for an answer in between.
    let choice: 'allow' | 'deny' | 'timeout' | 'aborted' = 'timeout'
    for (;;) {
      if (next.signal.aborted) {
        choice = 'aborted'
        break
      }
      const mine = (await read($, pending)).find(one => one.id === id)
      if (mine?.answer) {
        choice = mine.answer
        break
      }
      const t = await $.clock.now()
      await update($, now, () => t)
      if (t >= deadline) {
        break
      }
      await $.process.run(['sleep', '1'], { timeoutMs: 5000 })
    }

    await update($, pending, list => list.filter(one => one.id !== id))

    if (choice === 'deny') {
      return { deny: DENIED }
    }
    if (choice === 'aborted') {
      return { deny: 'The subagent call was interrupted before it started.' }
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list: Pending[] = (await read($, pending)).filter(one => !one.answer)

    if (list.length === 0 || e.props.hasSurvey) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const t = await read($, now)
    const choose = (id: string, choice: 'allow' | 'deny') => () =>
      update($, pending, all => all.map(one => (one.id === id ? { ...one, answer: choice } : one)))

    return (
      <Box flexDirection="column">
        {list.map((one, index) => (
          <Box key={one.id}>
            <Text>
              Subagent <Text bold>{one.agentType}</Text>: {one.description}{' '}
            </Text>
            <Button
              key={`allow-${one.id}`}
              label="Allow"
              plain
              hotkey={index === 0 ? '1' : undefined}
              onPress={choose(one.id, 'allow')}
            />
            <Text> </Text>
            <Button
              key={`deny-${one.id}`}
              label="Deny"
              plain
              hotkey={index === 0 ? '2' : undefined}
              onPress={choose(one.id, 'deny')}
            />
            <Text dimColor> auto-allow in {countdown(one.deadline - t)}</Text>
          </Box>
        ))}
      </Box>
    )
  })
}
