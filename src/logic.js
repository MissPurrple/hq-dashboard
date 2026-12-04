// Pure logic shared by the window and the main process. No Electron, so it's testable with plain node.
// A "board" is { dashboards: [{ id, name, tasks: [{ id, title, status, due, priority, notes, link, done }] }] }.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HQ = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const day = s => (s || '').slice(0, 10);
  const toDate = s => new Date(day(s) + 'T12:00:00');
  const plusDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
  const daysFrom = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  const fmt = s => s ? toDate(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  const toneFor = hour => (hour >= 17 || hour < 4) ? 'pushy' : 'soft';
  function greeting(hour, name) {
    const who = name || 'there';
    if (hour < 5) return ['Still up, ', who, '?'];
    if (hour < 12) return ['Good morning, ', who, ''];
    if (hour < 17) return ['Good afternoon, ', who, ''];
    return ['Good evening, ', who, ''];
  }

  const isOpen = t => !t.done && t.status !== 'dropped';
  const byDue = (a, b) => (a.due ? 0 : 1) - (b.due ? 0 : 1) || (day(a.due) < day(b.due) ? -1 : day(a.due) > day(b.due) ? 1 : 0);
  const PRIORITY = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const allTasks = board => ((board && board.dashboards) || []).flatMap(d => (d.tasks || []).map(t => ({ ...t, dashboardId: d.id, dashboard: d.name })));
  const findTask = (board, id) => allTasks(board).find(t => t.id === id) || null;
  const dashboards = board => (board && board.dashboards) || [];

  function docket(board, today) {
    return allTasks(board).filter(t => isOpen(t) && t.due && day(t.due) <= today)
      .map(t => ({ ...t, late: daysFrom(t.due, today) }))
      .sort((a, b) => a.late - b.late || a.title.localeCompare(b.title));
  }
  function further(board, today) {
    const end = plusDays(today, 3);
    return allTasks(board).filter(t => isOpen(t) && t.due && day(t.due) > today && day(t.due) <= end)
      .sort((a, b) => (PRIORITY[a.priority] ?? 9) - (PRIORITY[b.priority] ?? 9) || byDue(a, b)).slice(0, 4);
  }
  const doing = board => allTasks(board).filter(t => isOpen(t) && t.status === 'doing');

  // the order that matters: overdue first, then priority, then due date
  const urgency = t => (t.late > 0 ? 1000 + t.late * 10 : 0) + (4 - (PRIORITY[t.priority] ?? 4)) * 5 + (t.status === 'doing' ? 3 : 0);
  function doFirst(board, today) {
    const dk = docket(board, today);
    if (!dk.length) return null;
    const top = dk.slice().sort((a, b) => urgency(b) - urgency(a))[0];
    return { ...top, why: top.late > 0 ? `${top.late} day${top.late > 1 ? 's' : ''} late` : 'due today' };
  }

  function items(dash, today) {
    return (dash.tasks || []).filter(isOpen).map(t => ({ ...t, dashboardId: dash.id, dashboard: dash.name, late: t.due ? daysFrom(t.due, today) : 0 })).sort(byDue);
  }
  function stats(dash, today) {
    const ts = dash.tasks || [], open = ts.filter(isOpen);
    const done = ts.filter(t => t.done).length;
    return { total: ts.length, done, open: open.length, doing: open.filter(t => t.status === 'doing').length, waiting: open.filter(t => t.status === 'waiting').length,
      late: open.filter(t => t.due && day(t.due) < today).length, pct: ts.length ? Math.round(done / ts.length * 100) : 0,
      next: open.slice().sort(byDue)[0] || null };
  }
  function behind(board, today) {
    return dashboards(board).map(d => ({ dashboard: d, late: stats(d, today).late })).filter(x => x.late >= 3).sort((a, b) => b.late - a.late);
  }

  function advice(t, today) {
    const late = t.due ? daysFrom(t.due, today) : 0;
    if (t.status === 'waiting' && late > 0) return { level: 'amber', text: 'Waiting and now late. Chase whoever you are waiting on today.' };
    if (late >= 7) return { level: 'red', text: 'Over a week late. Do it today, shrink it, or move the date. Don\'t let it sit.' };
    if (late >= 3) return { level: 'red', text: `${late} days late. Do this today, before starting anything new.` };
    if (late >= 1) return { level: 'amber', text: 'Behind. Clear this before new work.' };
    if (late === 0 && t.due) return { level: 'amber', text: 'Due today.' };
    return null;
  }

  function headline(items) {
    if (!items.length) return 'A clear desk. Use it to get ahead.';
    const late = items.filter(i => i.late > 0).length;
    return `${items.length} thing${items.length > 1 ? 's' : ''} on today${late ? `, ${late} carried over` : ''}.`;
  }

  function itemPrompt(t) {
    const lines = ["Hi Claude, I'm coming from my HQ dashboard. Here's where I'm at."];
    lines.push(`Task: ${t.title} (from my "${t.dashboard}" dashboard). Status: ${t.status}.${t.due ? ' Due ' + fmt(t.due) + '.' : ''}${t.priority ? ' Priority ' + t.priority + '.' : ''}`);
    if (t.notes) lines.push(`Notes: ${t.notes}`);
    if (t.link) lines.push(`Link: ${t.link}`);
    lines.push('', 'What I need from you: ');
    return lines.join('\n');
  }
  function dashboardPrompt(dash, today) {
    const open = items(dash, today);
    return `Hi Claude, I'm coming from my HQ dashboard. Help me move "${dash.name}" forward. Open tasks: ${open.slice(0, 8).map(t => `${t.title}${t.due ? ' (' + fmt(t.due) + ')' : ''}`).join('; ') || 'none'}.\n\nWhat I need from you: `;
  }

  return { ymd, day, plusDays, daysFrom, fmt, toneFor, greeting, isOpen, allTasks, findTask, dashboards, docket, further, doing, urgency, doFirst, items, stats, behind, advice, headline, itemPrompt, dashboardPrompt };
});
