# subagent-gate

A Claude Code mod that asks before Claude starts a subagent, and says yes on your behalf if you don't answer within five minutes.

Most subagent runs are fine. Now and then one isn't: a big accessibility sweep halfway through a session. This gives you a chance to say no without leaving the session stuck if you've wandered off to a meeting.

## What it does

When Claude calls the Agent tool, the call is held and a line appears above the prompt:

```
Subagent general-purpose: a11y sweep of the web UI 1: Allow 2: Deny auto-allow in 4:59
```

- **Allow**, or five minutes with no answer, lets the subagent run.
- **Deny** refuses the call and tells Claude: "The user declined this subagent run. Do not retry it or find another way round it: stop and ask the user why, then carry on with what they say." So you get asked, rather than Claude quietly working round you.
- If the mod itself fails, the call goes ahead. It never leaves a session stuck.

Press `1` to allow or `2` to deny while the prompt is empty. If you've already started typing, give the band the keyboard first with ctrl+x then tab. Mouse clicks don't reach the buttons in a standard terminal session.

`web-fetch` and `claude-code-guide` subagents run without asking, as they're just lookups.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install subagent-gate --marketplace ohnotnow/claude-subagent-ask
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install subagent-gate --marketplace ohnotnow/claude-subagent-ask
```

## Making it yours

Everything you'd want to change is a constant at the top of `hooks/register.tsx`:

- `WAIT_MS`: how long to wait before auto-allowing.
- `ALWAYS_ALLOWED`: subagent types that never ask.
- `NOTIFY_URL`: when a subagent is waiting, the mod POSTs `{"message": "..."}` as JSON here. It points at the `/heythere` endpoint of [Blether](https://github.com/ohnotnow/blether), which reads the message out loud. If nothing is listening the request just fails quietly, so it's harmless, but swap in your own endpoint or delete the `$.http.fetch` call.

Fork the repo, change what you like, and install from your fork. To try changes from a local folder: `claude --plugin-dir /path/to/your/copy`.

Tests run with `claude plugin test .`.
