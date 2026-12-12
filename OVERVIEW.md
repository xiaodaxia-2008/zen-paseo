# zen-paseo

This plugin adds AI-assisted input correction and makes file references with line numbers in chat messages directly clickable.

## How it works

1. Choose a provider, model, thinking level, reuse limit, and editable system prompt in the plugin settings. Alternatively, switch to direct API mode, configure an OpenAI-compatible endpoint and API key there, fetch the endpoint's model list, and pick a model from it.
2. Use the sparkle button in an agent chat composer, or its configurable keyboard shortcut, to correct the current input without sending it to the active chat agent.
3. In agent mode, the plugin creates and reuses its own hidden background agent, rotating it when its configuration changes or it reaches the reuse limit. In direct API mode, the plugin server calls the configured endpoint itself and no agent is started.
4. The plugin asks the background agent for a validated correction and replaces the composer only if the user has not edited it while waiting.
5. A client timeline transformer also detects file references with line numbers and adds clickable file chips below assistant messages.

## Supported platforms and versions

- Works on desktop, web, and mobile Paseo clients.
- Requires Paseo `>=0.20.2`.

## Capabilities and limits

- AI correction sends the current composer text to a plugin-managed background agent in a temporary working directory.
- A hotword list is sent with every correction as context. Corrected input/output pairs are kept locally (latest 300) and periodically summarized into new hotwords (error-prone and domain terms, excluding common words); both can be managed or cleared in settings.
- The plugin reuses that agent only up to the configured turn limit and does not interrupt running work or approve permission requests.
- Correction results are validated before they can replace the composer, and concurrent user edits are never overwritten.
- Fenced code blocks and HTTP/HTTPS URLs are ignored to avoid false positives.
