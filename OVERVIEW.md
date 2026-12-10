# Chat File Line Opener

This plugin makes file references that include line numbers in Paseo chat messages directly clickable, opening the target file in Paseo's built-in file viewer at the specified line or line range.

## How it works

1. A client timeline transformer inspects assistant messages for file references with line numbers, including Markdown links (`[file](path#L10-L20)`), `file://` URLs, inline code spans (`` `src/app.ts:42` ``), and plain-text references (`src/app.ts:42:5`).
2. When references with line numbers are found, a compact row of clickable file chips appears below the message.
3. Selecting any chip opens `paseo/file` in the workspace layout with `path`, `lineStart`, and optional `lineEnd`.

## Supported platforms and versions

- Works on desktop, web, and mobile Paseo clients.
- Requires Paseo `>=0.20.2`.

## Capabilities and limits

- Runs only on the client and reads no external network services or credentials.
- Fenced code blocks and HTTP/HTTPS URLs are ignored to avoid false positives.
