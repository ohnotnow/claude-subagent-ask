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
const PANE_PREFIX = 'subagent-gate-'

const pending = atom({ plugin: 'subagent-gate', key: 'pending' } as const, [], {
  shape: 'pending-1',
})
const now = atom({ plugin: 'subagent-gate', key: 'now' } as const, 0)

const countdown = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// Pane ids allow only letters, digits, _ and -, up to 64 characters.
const paneId = (toolUseId: string): string =>
  (PANE_PREFIX + toolUseId.replace(/[^A-Za-z0-9_-]/g, '')).slice(0, 64)

export const register: Register = on => {
  on('tool.call', { tool: 'Agent' }, async ($, e, next) => {
    const agentType = e.subagent_type ?? 'general-purpose'
    if (ALWAYS_ALLOWED.has(agentType)) {
      return next(e)
    }
    const id = paneId(e.tool_use_id)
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
          message: `Subagent waiting. ${agentType}: ${e.description}. Auto-allows in ${WAIT_MS / 60000} minutes.`,
        }),
        timeoutMs: 5000,
      })
      .catch(() => undefined)

    const tick = $.clock.every(1000, () => {
      void $.clock.now().then(t => update($, now, () => t))
    })

    // A hook's own time is capped (10 to 40 seconds), so it can't simply sit on
    // a promise for five minutes. Waiting on a pane's close doesn't count
    // against that cap, as it waits on a person. The buttons and the timer
    // each close the pane with their answer.
    const opening = $.ui.open({ id, title: 'Subagent waiting', focus: true, wait: true })
    const timer = $.clock.after(WAIT_MS, () => {
      void $.ui.close({ id, value: 'timeout' })
    })
    const closed = await opening.finally(() => {
      timer.cancel()
      tick.cancel()
    })

    await update($, pending, list => list.filter(one => one.id !== id))

    if (!closed.isPlaced) {
      // Nowhere to show it (too narrow, or no screen): close it and let the call run.
      await $.ui.close({ id })
      return next(e)
    }
    if (closed.value === 'deny') {
      return { deny: DENIED }
    }
    if (next.signal.aborted) {
      return { deny: 'The subagent call was interrupted before it started.' }
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    const list: Pending[] = await read($, pending)
    const one = list.find(item => item.id === e.requestId)

    if (!one) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const t = await read($, now)

    return (
      <Box flexDirection="column">
        <Text>
          Subagent <Text bold>{one.agentType}</Text>: {one.description}
        </Text>
        <Box>
          <Button
            key="allow"
            label="Allow"
            variant="primary"
            hotkey="y"
            onPress={() => $.ui.close({ id: one.id, value: 'allow' })}
          />
          <Text> </Text>
          <Button
            key="deny"
            label="Deny"
            hotkey="n"
            onPress={() => $.ui.close({ id: one.id, value: 'deny' })}
          />
          <Text dimColor> auto-allow in {countdown(one.deadline - t)}</Text>
        </Box>
      </Box>
    )
  })
}
