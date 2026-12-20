# zen-paseo

This plugin proofreads composer text with a model you configure, learns your hotwords from correction history, tracks token usage and estimated cost, and makes file references with line numbers in chat messages clickable.

## How it works

1. In the plugin settings, choose how corrections are produced. Direct API mode is the default:
   - Agent mode: pick a Paseo provider, a model, and a thinking level. The plugin creates and reuses its own hidden background agent in a temporary working directory, rotating it when the configuration changes or it reaches the reuse limit you set (5, 10, 20, or 50 turns).
   - Direct API mode: enter an OpenAI-compatible base URL, API key, and model. The plugin server calls the endpoint itself for each correction, with no agent started. You can fetch the endpoint's model list in settings and pick a model from it; returned context limits and prices are shown to help you choose.
   - Zenny mode: call Zenny's local HTTP service instead (default `http://127.0.0.1:8767`, `POST /api/polish`). Zenny applies its own model and system prompt, while the plugin sends the text to correct plus its own hotword list as context.
   - Minimal mode: no model is called at all. Clicking AI correction only prefixes the text with a note saying it is speech-recognition output that may contain errors, so the receiving agent corrects its understanding from context and then answers. This mode costs no tokens and records no history.
2. AI correction can be switched on or off from plugin settings ("启用 AI 修正", on by default). When off, the composer triggers, mode selector and pill are hidden, and the server rejects correction requests; the saved model and prompt settings are kept for when it is switched back on. Type in any composer — a running agent chat, a new agent draft, or the New workspace screen — and use the sparkle button in the composer toolbar (wide layouts), the AI correction pill above the composer (compact and mobile layouts), the default shortcut Mod+Shift+L, or the Command Center entry. The text is never sent to the active chat agent. The pill above the composer shows the current mode on every layout with an up-arrow hint; tapping it opens a small local menu to choose the mode the button runs by default on that device (direct, Zenny, minimal annotate-only, or agent), so you do not have to revisit settings to switch. Before an agent exists — a new agent draft or the New workspace screen — Paseo mounts no composer-pill row, so the same mode selector appears in the composer toolbar instead; it disappears once the pill can show.
3. In direct and agent modes the correction runs with a short prompt shape: the editable system prompt (the default is a voice-input text post-processor that only fixes typos, homophones, punctuation, and sentence breaks) plus a user prompt that wraps context, hotwords, and your input in tags. The model returns plain corrected text, and the composer is replaced only if you did not edit it while waiting.
4. Hotwords — your proper nouns and domain terms — are sent with every correction. Write {{hotwords}} in the system prompt to splice the list in there, or leave it out and the list is sent in the user prompt instead. The context tag is currently always empty; no screen or conversation content is captured for it.
5. After each correction that changes the text, the original and corrected pair is kept on the daemon host (latest 300). Every 20 unsummarized pairs — or whenever you press the button in settings — the configured model reviews the history and extracts new hotwords: error-prone words and domain vocabulary, excluding common words and punctuation-only fixes. New terms are merged into the list automatically.
6. Token usage is accumulated persistently per model and shown in settings: calls, input/output/cached tokens, and estimated cost, with an expandable per-model breakdown that lists only models actually called. Prices from the fetched model catalog are used for estimates; if an endpoint reports an actual cost, that is used instead.
7. Separately, a timeline transformer detects file references with line numbers in assistant messages and adds clickable chips below them that open the file at that line. Only the first four chips show by default; messages with more references get a "Show N more" toggle that expands and collapses the rest.

## Setup

- Agent mode needs no extra account: use a provider you have already signed in to on this Host.
- Direct API mode needs an endpoint, API key, and model name from your provider (for example an OpenAI-compatible gateway). The API key is stored in this Host's plugin settings and is used only by the plugin server when calling the endpoint; it is shown masked in settings. A reasoning effort level can be sent optionally.
- Settings are scoped to the Host: configure once on the desktop and phones connected to the same Host share the configuration, hotwords, history, and statistics.
- The system prompt and hotword list (one term per line) are editable in settings. Hotwords and history are stored on the daemon host and can be cleared there.

## Supported platforms and versions

- Works on desktop, web, and mobile Paseo clients.
- Requires Paseo `>=0.20.2`.

## Capabilities and limits

- Correction text, hotwords, and the system prompt are sent to the configured provider or endpoint on every correction. In agent mode that is a plugin-managed hidden background agent; in direct API mode the request is stateless and contains only the system prompt and the current text; in Zenny mode only the text and hotwords go to the local Zenny service.
- The background agent never receives tool approvals; if it asks for permission, the correction fails instead of approving anything. Long model lists are picked from a bounded, scrollable list in both modes.
- Direct API details vary by endpoint: model lists, limits, and prices are shown only when the endpoint returns them, prices are base rates (time-based multipliers are ignored), and an unsupported reasoning effort value may be ignored or rejected by the endpoint. In Zenny mode, the plugin's system prompt is not sent (Zenny uses its own) and its hotwords ride along as context, and Zenny does not report token usage back, so those corrections are absent from the plugin's usage statistics.
- History keeps only pairs whose text changed, truncated per entry, and is capped at 300 entries; hotwords are capped at 300 terms. Hotword extraction is model-based, so borderline terms can slip in or out; review the list in settings.
- Usage statistics cover both modes. Estimated costs count only calls whose model pricing is known; the settings show how many calls were priced. Resetting statistics also clears stored pricing snapshots, which are repopulated the next time a model list is fetched.
- Correction results must be non-empty plain text; concurrent edits in the composer are never overwritten, and a correction times out after 120 seconds.
- Fenced code blocks and HTTP/HTTPS URLs are ignored when detecting file references, to avoid false positives.
