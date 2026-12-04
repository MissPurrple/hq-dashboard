// Reads one HTML dashboard and finds its tasks and links. Runs in the main process (never renders the HTML).
//
// Where tasks come from, best first:
//   1. An HQ block:  <script type="application/json" id="hq-data">{ "tasks": [ … ] }</script>
//   2. Marked elements: <li data-hq-task data-status="doing" data-due="2026-12-10">Write intro</li>
//   3. Checkbox lists: <label><input type="checkbox" checked> Book venue</label>, or "[x] Book venue"
//   4. Task tables: a table with a Task/Title/Item column plus Status, Due or a checkbox column
// Links (<a href="https://…">) become the dashboard's connections.
const { parse } = require('node-html-parser');

const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const cut = (s, n) => { s = clean(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// ---------- status ----------
function normStatus(raw, checked) {
  const s = clean(raw).toLowerCase();
  if (checked === false) return 'todo';
  if (/\bnot (yet )?(started|done|complete[d]?|begun)\b|^(to ?do|todo|backlog|open|planned|new)$/.test(s)) return 'todo';
  if (checked === true || /\b(done|complete[d]?|finished|shipped|posted|published|closed|resolved|✓|✔|✅|yes)\b|^x$/.test(s)) return 'done';
  if (/\b(in progress|in-progress|doing|wip|active|started|ongoing|working)\b/.test(s)) return 'doing';
  if (/\b(waiting|blocked|on hold|hold|paused|pending review|review)\b/.test(s)) return 'waiting';
  if (/\b(cancel+ed|dropped|won'?t do|skipped)\b/.test(s)) return 'dropped';
  return 'todo';
}

// ---------- dates ----------
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const pad = n => String(n).padStart(2, '0');
function normDate(raw, today) {
  const d = parseDate(raw, today);
  if (!d || d.explicitYear) return d && d.value;
  // no year given: if it would be over 6 months ago, it means next year ("Due 12 Jan" in December)
  const t = new Date((today || new Date().toISOString().slice(0, 10)) + 'T12:00:00');
  const v = new Date(d.value + 'T12:00:00');
  if ((t - v) / 864e5 > 183) v.setFullYear(v.getFullYear() + 1);
  return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
}
function parseDate(raw, today) {
  const s = clean(raw);
  if (!s) return null;
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return { value: `${m[1]}-${pad(m[2])}-${pad(m[3])}`, explicitYear: true };
  const year = Number((today || new Date().toISOString()).slice(0, 4));
  const month = w => MONTHS[w.slice(0, 4).toLowerCase()] ?? MONTHS[w.slice(0, 3).toLowerCase()];
  m = /(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?(?:,?\s+(\d{4}))?/i.exec(s); // 4 Dec 2026
  if (m && month(m[2]) != null) return { value: `${m[3] || year}-${pad(month(m[2]) + 1)}-${pad(m[1])}`, explicitYear: !!m[3] };
  m = /([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/i.exec(s); // Dec 4, 2026
  if (m) {
    const mo = month(m[1]);
    if (mo != null) return { value: `${m[3] || year}-${pad(mo + 1)}-${pad(m[2])}`, explicitYear: !!m[3] };
  }
  m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); // 04/12/2026 → day/month (most of the world)
  if (m) return { value: `${m[3]}-${pad(m[2])}-${pad(m[1])}`, explicitYear: true };
  return null;
}

function normPriority(raw) {
  const s = clean(raw).toLowerCase();
  if (!s) return '';
  if (/^p?0$|urgent|critical|highest/.test(s)) return 'P0';
  if (/^p?1$|high/.test(s)) return 'P1';
  if (/^p?2$|med/.test(s)) return 'P2';
  if (/^p?3$|low/.test(s)) return 'P3';
  return cut(raw, 20);
}

// ---------- the four readers ----------
function fromHqBlock(root, today) {
  const el = root.querySelector('script#hq-data') || root.querySelector('script[type="application/hq+json"]');
  if (!el) return null;
  let json;
  try { json = JSON.parse(el.rawText || el.text || ''); } catch (e) { return { error: 'The HQ block in this dashboard is not valid JSON.' }; }
  const list = Array.isArray(json) ? json : Array.isArray(json.tasks) ? json.tasks : [];
  const tasks = list.filter(t => t && (t.title || t.task || t.name)).map(t => ({
    title: cut(t.title || t.task || t.name, 200),
    status: normStatus(t.status, t.done === true ? true : undefined),
    due: normDate(t.due || t.deadline || '', today),
    priority: normPriority(t.priority),
    project: cut(t.project || t.area || '', 60),
    notes: cut(t.notes || t.description || '', 600),
    link: typeof t.link === 'string' && /^https?:\/\//.test(t.link) ? t.link : ''
  }));
  const links = Array.isArray(json.links) ? json.links.filter(l => l && /^https?:\/\//.test(l.url || '')).map(l => ({ label: cut(l.label || l.url, 60), url: l.url })) : null;
  return { tasks, links, title: typeof json.title === 'string' ? cut(json.title, 80) : null };
}

function fromMarked(root, today) {
  return root.querySelectorAll('[data-hq-task]').map(el => ({
    title: cut(el.getAttribute('data-title') || el.text, 200),
    status: normStatus(el.getAttribute('data-status'), el.getAttribute('data-done') === 'true' ? true : undefined),
    due: normDate(el.getAttribute('data-due') || '', today),
    priority: normPriority(el.getAttribute('data-priority')),
    project: cut(el.getAttribute('data-project') || '', 60),
    notes: '', link: ''
  })).filter(t => t.title);
}

// "Call the accountant — due 5 Dec" → title "Call the accountant", due 5 Dec
function splitDue(text, today) {
  const due = normDate(text, today);
  const title = due ? text.replace(/\s*[—–-]?\s*\b(due|by|before|deadline)\b.*$/i, '') : text;
  return { title: cut(title || text, 200), due };
}
function textNear(input) {
  const label = input.closest('label');
  if (label) return label.text;
  const li = input.closest('li') || input.closest('p') || input.closest('div');
  return li ? li.text : '';
}
function fromChecklists(root, today) {
  const out = [];
  const seenRows = new Set();
  for (const inp of root.querySelectorAll('input[type="checkbox"]')) {
    if (inp.closest('table')) continue; // tables are read separately
    const host = inp.closest('label') || inp.closest('li') || inp.parentNode;
    if (!host || seenRows.has(host)) continue;
    seenRows.add(host);
    const text = clean(textNear(inp));
    if (!text) continue;
    const { title, due } = splitDue(text, today);
    out.push({ title, status: inp.hasAttribute('checked') ? 'done' : 'todo', due, priority: '', project: '', notes: '', link: '' });
  }
  for (const li of root.querySelectorAll('li')) {
    const t = clean(li.text);
    const m = /^(\[( |x|X)\]|☐|☑|✅|✔|✓)\s*(.+)$/.exec(t);
    if (!m || li.querySelector('input[type="checkbox"]')) continue;
    const { title, due } = splitDue(m[3], today);
    out.push({ title, status: /x|X|☑|✅|✔|✓/.test(m[1]) ? 'done' : 'todo', due, priority: '', project: '', notes: '', link: '' });
  }
  return out;
}

const COL = {
  title: /^(task|tasks|title|item|to ?do|action|deliverable|what|name|step)s?$/i,
  status: /status|state|stage|progress|done\??/i,
  due: /due|deadline|date|when|by$/i,
  priority: /priority|prio|urgency/i,
  project: /project|area|category|stream|epic/i,
  notes: /notes?|details?|description|comment/i
};
function fromTables(root, today) {
  const out = [];
  for (const table of root.querySelectorAll('table')) {
    const rows = table.querySelectorAll('tr');
    if (rows.length < 2) continue;
    const head = rows[0].querySelectorAll('th,td').map(c => clean(c.text));
    const idx = {};
    head.forEach((h, i) => { for (const [k, re] of Object.entries(COL)) if (idx[k] == null && re.test(h)) idx[k] = i; });
    if (idx.title == null) continue;
    const hasCheckbox = !!table.querySelector('input[type="checkbox"]');
    if (idx.status == null && idx.due == null && !hasCheckbox) continue; // not a task table
    for (const row of rows.slice(1)) {
      const cells = row.querySelectorAll('td,th');
      const title = cells[idx.title] && clean(cells[idx.title].text);
      if (!title) continue;
      const box = row.querySelector('input[type="checkbox"]');
      const statusText = idx.status != null && cells[idx.status] ? cells[idx.status].text : '';
      out.push({
        title: cut(title, 200),
        status: normStatus(statusText, box ? box.hasAttribute('checked') : undefined),
        due: idx.due != null && cells[idx.due] ? normDate(cells[idx.due].text, today) : null,
        priority: idx.priority != null && cells[idx.priority] ? normPriority(cells[idx.priority].text) : '',
        project: idx.project != null && cells[idx.project] ? cut(cells[idx.project].text, 60) : '',
        notes: idx.notes != null && cells[idx.notes] ? cut(cells[idx.notes].text, 600) : '',
        link: (() => { const a = row.querySelector('a[href]'); const h = a && a.getAttribute('href'); return h && /^https?:\/\//.test(h) ? h : ''; })()
      });
    }
  }
  return out;
}

function links(root) {
  const seen = new Set(), out = [];
  for (const a of root.querySelectorAll('a[href]')) {
    const url = a.getAttribute('href');
    if (!/^https?:\/\//i.test(url || '') || seen.has(url)) continue;
    seen.add(url);
    out.push({ label: cut(a.text || url, 60) || url, url });
    if (out.length >= 15) break;
  }
  return out;
}

// Plain text of the page, for the optional Claude reader.
function pageText(html) {
  const root = parse(html, { blockTextElements: { script: false, style: false, noscript: false } });
  return clean(root.text);
}

function extract(html, today) {
  const root = parse(String(html || ''), { blockTextElements: { script: true, style: false, noscript: false, pre: true } });
  const pageTitle = cut((root.querySelector('title') || root.querySelector('h1') || { text: '' }).text, 80);
  const hq = fromHqBlock(root, today);
  if (hq && hq.error) return { title: pageTitle, tasks: [], links: links(root), method: 'error', error: hq.error };
  if (hq) return { title: hq.title || pageTitle, tasks: dedupe(hq.tasks), links: hq.links || links(root), method: 'hq-block' };
  const marked = fromMarked(root, today);
  const tasks = marked.length ? marked : [...fromTables(root, today), ...fromChecklists(root, today)];
  return { title: pageTitle, tasks: dedupe(tasks), links: links(root), method: tasks.length ? (marked.length ? 'marked' : 'auto') : 'none' };
}

function dedupe(tasks) {
  const seen = new Map();
  return tasks.filter(t => { const k = t.title.toLowerCase(); if (seen.has(k)) return false; seen.set(k, 1); return true; });
}

module.exports = { extract, pageText, normStatus, normDate, normPriority };
