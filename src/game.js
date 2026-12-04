// The "System": XP, rank, daily quest, streak, quests, accounts and the weekly report. Pure functions.
// completions: [{ id, title, dashboard, date: 'YYYY-MM-DD', xp }] (kept on this PC by the main process).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic'));
  else root.GAME = factory(root.HQ);
})(typeof self !== 'undefined' ? self : this, function (H) {
  const PRIO_BONUS = { P0: 10, P1: 5 };
  const xpFor = t => 10 + (PRIO_BONUS[t.priority] || 0);

  // Level n starts at 50*n*(n-1) XP: 0, 100, 300, 600, 1000…
  const levelStart = n => 50 * n * (n - 1);
  const RANKS = [[40, 'S'], [30, 'A'], [20, 'B'], [10, 'C'], [5, 'D'], [1, 'E']];
  function level(xp) {
    let n = 1; while (levelStart(n + 1) <= xp) n++;
    const from = levelStart(n), to = levelStart(n + 1);
    return { level: n, rank: RANKS.find(([min]) => n >= min)[1], xp, into: xp - from, need: to - from, pct: Math.round((xp - from) / (to - from) * 100) };
  }

  const QUEST_SIZE = 5;
  function status(board, completions, today, bonus = []) {
    const comp = completions || [];
    const xp = comp.reduce((a, c) => a + c.xp, 0) + bonus.reduce((a, b) => a + b.xp, 0);
    const todayDone = comp.filter(c => c.date === today);
    const open = H.docket(board, today).length;
    const target = Math.min(QUEST_SIZE, todayDone.length + open);
    const days = new Set([...comp.map(c => c.date), ...bonus.map(b => b.date)]);
    let streak = 0, d = days.has(today) ? today : H.plusDays(today, -1);
    while (days.has(d)) { streak++; d = H.plusDays(d, -1); }
    const xpToday = todayDone.reduce((a, c) => a + c.xp, 0) + bonus.filter(b => b.date === today).reduce((a, b) => a + b.xp, 0);
    return { ...level(xp), today: { cleared: todayDone.length, open, target, xp: xpToday, complete: target > 0 && todayDone.length >= target }, streak };
  }

  // ---------- quests: the most urgent open work, with a time limit; Reject swaps it ----------
  const HOUR = 3600e3;
  const COOLDOWN = { rejected: 3 * 24 * HOUR, expired: 12 * HOUR, cleared: 365 * 24 * HOUR };
  function nextQuest(board, today, now, log = []) {
    const blocked = key => log.some(e => e.key === key && now - e.at < COOLDOWN[e.result]);
    const pool = [...H.docket(board, today), ...H.further(board, today), ...H.doing(board)]
      .map(t => ({ ...t, late: t.late ?? (t.due ? H.daysFrom(t.due, today) : 0) }))
      .sort((a, b) => H.urgency(b) - H.urgency(a));
    const t = pool.find(x => !blocked('task:' + x.id));
    if (!t) return null;
    const big = ['P0', 'P1'].includes(t.priority) || t.late >= 3;
    const why = t.late > 0 ? `${t.late} day${t.late > 1 ? 's' : ''} late. Clearing it takes pressure off everything else.` : t.due === today ? 'Due today.' : 'One of the most urgent things on your dashboards.';
    return { key: 'task:' + t.id, id: t.id, title: t.title, dashboard: t.dashboard, why, big, bonus: big ? 50 : 25, startedAt: now, expiresAt: now + (big ? 24 : 6) * HOUR };
  }
  const questDone = (quest, board) => { const t = quest && H.findTask(board, quest.id); return !!t && t.done; };

  // ---------- accounts you choose to track ----------
  // platforms: [{ key, name, start, goal, goalDate }]; history: [{ date, key, value }]
  function accounts(platforms, history, today) {
    return (platforms || []).map(p => {
      const rows = (history || []).filter(e => e.key === p.key).sort((a, b) => a.date < b.date ? -1 : 1);
      const now = rows[rows.length - 1];
      const value = now ? now.value : Number(p.start) || 0;
      const base = rows.filter(e => e.date <= H.plusDays(today, -7)).pop() || rows[0];
      const weeksLeft = p.goalDate ? Math.max(1, H.daysFrom(today, p.goalDate) / 7) : null;
      const goal = Number(p.goal) || 0;
      return { ...p, value, week: base && now && base.date !== now.date ? value - base.value : null,
        pct: goal > (Number(p.start) || 0) ? Math.max(0, Math.min(100, Math.round((value - (Number(p.start) || 0)) / (goal - (Number(p.start) || 0)) * 100))) : 0,
        perWeek: goal && weeksLeft ? Math.max(0, Math.ceil((goal - value) / weeksLeft)) : null, stale: !now || H.daysFrom(now.date, today) > 7 };
    });
  }

  // ---------- weekly report ----------
  const monday = today => { const d = new Date(H.day(today) + 'T12:00:00'); return H.plusDays(today, -((d.getDay() + 6) % 7)); };
  function weekly(board, completions, bonus, platforms, history, today) {
    const from = monday(today), to = H.plusDays(from, 6);
    const comp = (completions || []).filter(c => c.date >= from && c.date <= to);
    const by = {};
    for (const c of comp) { by[c.dashboard] = by[c.dashboard] || { dashboard: c.dashboard, count: 0, xp: 0 }; by[c.dashboard].count++; by[c.dashboard].xp += c.xp; }
    const ranked = Object.values(by).sort((a, b) => b.xp - a.xp);
    const quests = (bonus || []).filter(b => b.date >= from && b.date <= to);
    const acc = accounts(platforms, history, today).map(a => {
      const rows = (history || []).filter(e => e.key === a.key);
      const end = rows.filter(e => e.date <= to).sort((x, y) => x.date < y.date ? -1 : 1).pop();
      const start = rows.filter(e => e.date < from).sort((x, y) => x.date < y.date ? -1 : 1).pop();
      return { ...a, gain: end && start ? end.value - start.value : null };
    });
    const wins = [];
    if (ranked[0]) wins.push(`Strongest dashboard: ${ranked[0].dashboard} (${ranked[0].count} done, +${ranked[0].xp} XP).`);
    if (quests.length) wins.push(`${quests.length} quest${quests.length > 1 ? 's' : ''} cleared.`);
    const best = acc.filter(a => a.gain > 0).sort((a, b) => b.gain - a.gain)[0];
    if (best) wins.push(`Best account: ${best.name} +${best.gain.toLocaleString()}.`);
    const lag = H.behind(board, today)[0];
    const focus = lag ? `Catch up on ${lag.dashboard.name}: ${lag.late} items behind.` : 'Keep the same rhythm next week.';
    return { from, to, cleared: comp.length, xp: comp.reduce((a, c) => a + c.xp, 0) + quests.reduce((a, b) => a + b.xp, 0), dashboards: ranked, accounts: acc, wins, focus };
  }

  const DAILY_XP_GOAL = 50;
  return { xpFor, level, status, QUEST_SIZE, nextQuest, questDone, accounts, weekly, monday, DAILY_XP_GOAL };
});
