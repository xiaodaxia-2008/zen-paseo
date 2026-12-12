# zen-paseo

This plugin adds AI-assisted input correction and makes file references with line numbers in chat messages directly clickable.

## How it works

1. Choose a dedicated correction agent in the plugin settings.
2. Use the sparkle button in an agent chat composer, or its configurable keyboard shortcut, to correct the current input without sending it to the active chat agent.
3. The plugin asks the selected agent for a validated correction and replaces the composer only if the user has not edited it while waiting.
4. A client timeline transformer also detects file references with line numbers and adds clickable file chips below assistant messages.

## Supported platforms and versions

- Works on desktop, web, and mobile Paseo clients.
- Requires Paseo `>=0.20.2`.

## Capabilities and limits

- AI correction sends the current composer text to the selected Paseo agent and records the request in that agent's conversation history.
- The correction agent must be idle. The plugin does not interrupt running work or approve permission requests.
- Correction results are validated before they can replace the composer, and concurrent user edits are never overwritten.
- Fenced code blocks and HTTP/HTTPS URLs are ignored to avoid false positives.
