// Run with: npm test
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const H = require('../src/logic');
const G = require('../src/game');
const { extract } = require('../src/extract');
const today = '2026-12-04';
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ✓ ' + name); };

// Build a board from the sample dashboards, the way the main process does
const board = { dashboards: ['launch-plan.html', 'weekly.html', 'studio.html'].map((f, i) => {
  const r = extract(fs.readFileSync(path.join(__dirname, 'dashboards', f), 'utf8'), today);
  return { id: 'd' + i, name: r.title, tasks: r.tasks.map((t, j) => ({ ...t, id: `d${i}t${j}`, done: t.status === 'done' })) };
}) };

console.log('logic');
test('docket: open tasks due today or late, across all dashboards; done/dropped left out', () => {
  const dk = H.docket(board, today).map(t => [t.title, t.late]);
  assert.deepStrictEqual(dk, [['Edit episode 4', 0], ['Record the demo video', 0], ['Write the announcement post', 1], ['Pitch two sponsors', 3]]);
});
test('do first: the most overdue', () => {
  assert.strictEqual(H.doFirst(board, today).title, 'Pitch two sponsors');
});
test('next 3 days, by priority', () => {
  assert.deepStrictEqual(H.further(board, today).map(t => t.title), ['Call the accountant']);
});
test('per-dashboard stats and lists', () => {
  const s = H.stats(board.dashboards[0], today);
  assert.deepStrictEqual([s.total, s.done, s.open, s.doing, s.waiting, s.late], [5, 1, 4, 1, 1, 1]);
  assert.strictEqual(H.items(board.dashboards[0], today)[0].title, 'Write the announcement post');
});
test('advice by lateness', () => {
  assert.strictEqual(H.advice({ due: '2026-12-03' }, today).level, 'amber');
  assert.ok(/3 days late/.test(H.advice({ due: '2026-12-01' }, today).text));
  assert.ok(/week late/.test(H.advice({ due: '2026-11-20' }, today).text));
  assert.strictEqual(H.advice({ due: '2026-12-09' }, today), null);
});
test('greeting uses the name you give it', () => {
  assert.deepStrictEqual(H.greeting(9, 'Sam'), ['Good morning, ', 'Sam', '']);
  assert.deepStrictEqual(H.greeting(9, ''), ['Good morning, ', 'there', '']);
});
test('XP, level, streak, daily quest of 5', () => {
  const comp = [{ id: 'a', date: '2026-12-02', xp: 10 }, { id: 'b', date: '2026-12-03', xp: 20 }, { id: 'c', date: today, xp: 15 }];
  const st = G.status(board, comp, today);
  assert.strictEqual(st.xp, 45);
  assert.strictEqual(st.level, 1);
  assert.strictEqual(st.streak, 3);
  assert.strictEqual(st.today.xp, 15);
  assert.strictEqual(st.today.target, 5);
  assert.deepStrictEqual([G.level(100).level, G.level(1000).rank], [2, 'D']);
});
test('quests: most urgent first, 24 h for big ones, Reject keeps it away, done when ticked', () => {
  const now = Date.parse('2026-12-04T09:00:00Z');
  const q = G.nextQuest(board, today, now, []);
  assert.strictEqual(q.title, 'Pitch two sponsors');
  assert.strictEqual(q.big, true);
  assert.strictEqual(q.expiresAt - now, 24 * 3600e3);
  const q2 = G.nextQuest(board, today, now, [{ key: q.key, at: now, result: 'rejected' }]);
  assert.notStrictEqual(q2.key, q.key);
  const b2 = JSON.parse(JSON.stringify(board)); b2.dashboards[2].tasks.find(t => t.id === q.id).done = true;
  assert.strictEqual(G.questDone(q, b2), true);
});
test('accounts you define: weekly change and pace', () => {
  const platforms = [{ key: 'news', name: 'Newsletter', start: 100, goal: 300, goalDate: '2027-03-01' }];
  const hist = [{ date: '2026-11-20', key: 'news', value: 110 }, { date: today, key: 'news', value: 150 }];
  const a = G.accounts(platforms, hist, today)[0];
  assert.deepStrictEqual([a.value, a.week, a.pct], [150, 40, 25]);
  assert.ok(a.perWeek > 0);
});
test('weekly report', () => {
  const comp = [{ id: 'x', dashboard: 'Studio', date: '2026-12-01', xp: 20 }, { id: 'y', dashboard: 'Studio', date: '2026-12-02', xp: 10 }];
  const r = G.weekly(board, comp, [{ date: '2026-12-02', xp: 25 }], [], [], today);
  assert.strictEqual(r.from, '2026-11-30');
  assert.ok(r.wins[0].startsWith('Strongest dashboard: Studio'));
  assert.strictEqual(r.xp, 55);
});
console.log(`${passed} logic tests passed`);
