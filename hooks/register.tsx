import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Pending } from '../types'

const WAIT_MS = 5 * 60 * 1000
// Subagent types that run without asking: cheap lookups, not real work.
const ALWAYS_ALLOWED = new Set(['web-fetch', 'claude-code-guide'])
const NOTIFY_URL = 'http://127.0.0.1:8001/notify'
const DENIED =
  'The user declined this subagent run. Do not retry it or find another way round it: ' +
  'stop and ask the user why, then carry on with what they say.'

type Answer = 'allow' | 'deny' | 'timeout' | 'aborted'

const pending = atom({ plugin: 'subagent-gate', key: 'pending' } as const, [], {
  shape: 'pending-1',
})
const now = atom({ plugin: 'subagent-gate', key: 'now' } as const, 0)

// Resolvers live in the module, not in state: they are functions, and a
// reload starting them over only means a waiting call runs out its timer.
const answers = new Map<string, (answer: Answer) => void>()

const countdown = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export const register: Register = on => {
  on('tool.call', { tool: 'Agent' }, async ($, e, next) => {
    const id = e.tool_use_id
    const agentType = e.subagent_type ?? 'general-purpose'
    if (ALWAYS_ALLOWED.has(agentType)) {
      return next(e)
    }
    const started = await $.clock.now()

    await update($, now, () => started)
    await update($, pending, list => [
      ...list,
      { id, description: e.description, agentType, deadline: started + WAIT_MS },
    ])

    void $.http
      .fetch(NOTIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Subagent waiting',
          message: `${agentType}: ${e.description}. Auto-allows in 5 minutes.`,
          sound: 'Ping',
        }),
        timeoutMs: 5000,
      })
      .catch(() => undefined)

    const tick = $.clock.every(1000, () => {
      void $.clock.now().then(t => update($, now, () => t))
    })

    const answer = await new Promise<Answer>(resolve => {
      answers.set(id, resolve)
      $.clock.after(WAIT_MS, () => resolve('timeout'))
      next.signal.addEventListener('abort', () => resolve('aborted'))
    })

    tick.cancel()
    answers.delete(id)
    await update($, pending, list => list.filter(one => one.id !== id))

    if (answer === 'deny') {
      return { deny: DENIED }
    }
    if (answer === 'aborted') {
      return { deny: 'The subagent call was interrupted before it started.' }
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list: Pending[] = await read($, pending)

    if (list.length === 0 || e.props.hasSurvey) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const t = await read($, now)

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
              variant="primary"
              hotkey={index === 0 ? 'y' : undefined}
              onPress={() => answers.get(one.id)?.('allow')}
            />
            <Text> </Text>
            <Button
              key={`deny-${one.id}`}
              label="Deny"
              hotkey={index === 0 ? 'n' : undefined}
              onPress={() => answers.get(one.id)?.('deny')}
            />
            <Text dimColor> auto-allow in {countdown(one.deadline - t)}</Text>
          </Box>
        ))}
      </Box>
    )
  })
}
