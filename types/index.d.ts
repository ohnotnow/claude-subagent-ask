export type Pending = {
  id: string
  description: string
  agentType: string
  deadline: number
}

declare module 'claude-code' {
  interface PluginState {
    'subagent-gate': { pending: Shaped<Pending[]>; now: number }
  }
}
