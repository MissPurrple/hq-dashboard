# Security notes

- **Dashboards are only read, never rendered.** HQ parses the HTML as text in the main process. Scripts in a dashboard never run, and nothing from a dashboard is shown as HTML.
- **Window:** sandboxed, no Node.js, strict Content Security Policy (no outside connections, no inline scripts), dev tools off in the installed app.
- **Requests from the window** are only accepted from HQ's own page and are checked (task ids, sizes, allowed values).
- **Links** open in your browser; local dashboards open only if they're in your list. HQ can't be navigated to other pages or files.
- **Permissions** (camera, microphone, location…) are always refused.
- **The optional Anthropic key** is encrypted with your Windows account (DPAPI) and never stored unencrypted.
- **Electron fuses:** the .exe can't be used as a Node.js runtime, ignores NODE_OPTIONS and debug flags, and checks its own files for tampering.
- **Build:** GitHub Actions pinned to exact commits, minimal permissions, dependency install scripts disabled, and a launch test on Windows before every release.
- Not encrypted: `%APPDATA%\HQ\` (settings, last copy of dashboards, ticks, XP). Anyone signed in to your Windows account can read it.
