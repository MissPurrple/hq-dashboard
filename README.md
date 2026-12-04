# HQ

All your HTML dashboards in one desk: a docket of what's due, quests, XP and levels, a focus timer, and a weekly report. HQ reads your dashboards. It never changes them.

## Install (Windows)

1. Download **HQ Setup x.y.z.exe** from the Releases page (or wherever it was shared with you).
2. Double-click it. HQ installs and opens.
3. If Windows says "Windows protected your PC": click **More info**, then **Run anyway**. This appears once, because the app isn't signed.

## First run

HQ asks:

1. **What to call you.**
2. **How often to check your dashboards.** 4 hours is the default. Local files are also re-read the moment you save them.
3. **A System colour.**
4. **Your dashboards**: HTML files, a folder of them (each file becomes a card), or web links.
5. **Accounts to track** (optional): followers, subscribers, sales, with a goal and a date. You type the new number in when it changes.

Everything can be changed later in **⚙ Settings**. **Start over…** in Settings resets HQ.

## Day to day

- **On the docket**: everything due today or late across all dashboards. It shows the 6 that matter most and folds the rest. **Do this first** picks the most overdue.
- **Tick the box** when something's done. It drops off and earns XP. Undo appears for a few seconds. Ticks are saved in HQ, not in your dashboard files.
- **Quest**: the most urgent thing right now. A normal one lasts 6 hours, a big one (P0/P1 or 3+ days late) lasts 24. Finish it for bonus XP, or **Reject** it for a new one.
- **System**: rank and level, daily quest (5 a day), XP today (goal 50), streak, focus blocks and the weekly report (Sunday evening).
- **Dashboards**: one card per dashboard. Click one for everything open; click a task for details, **Open dashboard**, or a ready-made **Claude prompt**.
- **Connections**: links found in your dashboards.
- **Focus timer**: set your own minutes (default 50 focus, 10 break).

## How HQ reads a dashboard

HQ looks for tasks in this order:

1. **An HQ block** (the most precise; see below).
2. **Marked elements**: anything with `data-hq-task`, plus optional `data-status`, `data-due`, `data-priority`.
   ```html
   <li data-hq-task data-status="doing" data-due="2026-12-10">Write the intro</li>
   ```
3. **Checkbox lists**: `<input type="checkbox">` items, and lines starting `[ ]` or `[x]`. A date in the text ("due 5 Dec") becomes the due date.
4. **Task tables**: a table with a **Task / Title / Item** column plus a **Status**, **Due** or checkbox column. Priority, Project and Notes columns are picked up too.

Status words HQ understands: *to do / not started*, *in progress / doing / WIP*, *waiting / blocked / on hold*, *done / complete / shipped*, *cancelled / dropped*.

### The HQ block

Add this anywhere in a dashboard (or ask Claude to add it when it builds one):

```html
<script type="application/json" id="hq-data">
{
  "title": "Launch",
  "tasks": [
    { "title": "Write the announcement", "status": "doing", "due": "2026-12-10", "priority": "P1", "notes": "Under 300 words", "link": "https://…" },
    { "title": "Book the call", "done": true }
  ],
  "links": [ { "label": "Brief", "url": "https://…" } ]
}
</script>
```

- `status`: `todo`, `doing`, `waiting` or `done` (or `"done": true`)
- `due`: `YYYY-MM-DD`
- `priority`: `P0` (most urgent) to `P3`

When a dashboard has an HQ block, HQ uses only that and doesn't guess.

### Optional: let Claude read the rest

In **Settings → Claude**, add an Anthropic API key and turn on **Let Claude read dashboards with no tasks found**. HQ then sends the text of those dashboards to Claude, only when they change, and shows the tasks it finds. The key is encrypted with your Windows account.

## Where your data lives

`%APPDATA%\HQ\`: settings, the last copy of your dashboards, your ticks and XP. Nothing is sent anywhere, except the web dashboards HQ fetches and, if you turn it on, the Claude reading above.

## For developers

Needs Node.js 22+.

```bash
npm install
```

```bash
npm start
```

```bash
npm test
```

Pushing to `main` builds the Windows installer with GitHub Actions and attaches it to a Release.

## License

MIT. See [LICENSE](LICENSE).
