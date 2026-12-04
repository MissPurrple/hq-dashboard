// Run with: npm test
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { extract, normStatus } = require('../src/extract');
const read = f => fs.readFileSync(path.join(__dirname, 'dashboards', f), 'utf8');
const today = '2026-12-04';
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ✓ ' + name); };
const pick = (r, title) => r.tasks.find(t => t.title === title);

console.log('extract');
test('task table: titles, statuses, dates in any format, priority, notes; non-task tables ignored', () => {
  const r = extract(read('launch-plan.html'), today);
  assert.strictEqual(r.method, 'auto');
  assert.strictEqual(r.title, 'Product launch');
  assert.strictEqual(r.tasks.length, 5);
  assert.deepStrictEqual(pick(r, 'Write the announcement post'), { title: 'Write the announcement post', status: 'doing', due: '2026-12-03', priority: 'P1', project: '', notes: 'Keep it under 300 words', link: '' });
  assert.strictEqual(pick(r, 'Book the launch call').status, 'done');
  assert.strictEqual(pick(r, 'Send press kit').status, 'waiting');
  assert.strictEqual(pick(r, 'Send press kit').due, '2026-12-09');
  assert.strictEqual(pick(r, 'Plan the follow-up email').due, '2026-12-12');
  assert.ok(!r.tasks.some(t => t.title === 'Signups'));
  assert.deepStrictEqual(r.links.map(l => l.label), ['Launch brief', 'Asset folder']);
});
test('checklists: ticked boxes are done, due dates found in the text, [x] / [ ] lists', () => {
  const r = extract(read('weekly.html'), today);
  assert.strictEqual(r.method, 'auto');
  assert.strictEqual(pick(r, 'Inbox zero').status, 'done');
  assert.deepStrictEqual([pick(r, 'Call the accountant').status, pick(r, 'Call the accountant').due], ['todo', '2026-12-05']);
  assert.strictEqual(pick(r, 'Pay rent').status, 'done');
  assert.strictEqual(pick(r, 'Renew passport').due, '2026-12-20');
  assert.strictEqual(r.tasks.length, 5);
});
test('HQ block wins: exact tasks, links and title', () => {
  const r = extract(read('studio.html'), today);
  assert.strictEqual(r.method, 'hq-block');
  assert.strictEqual(r.title, 'Studio');
  assert.strictEqual(r.tasks.length, 4);
  assert.deepStrictEqual(pick(r, 'Edit episode 4'), { title: 'Edit episode 4', status: 'doing', due: '2026-12-04', priority: 'P1', project: '', notes: 'Cut to 25 minutes', link: 'https://example.com/ep4' });
  assert.strictEqual(pick(r, 'Upload episode 3').status, 'done');
  assert.deepStrictEqual(r.links, [{ label: 'Studio drive', url: 'https://example.com/drive' }]);
});
test('marked elements (data-hq-task) replace guessing', () => {
  const r = extract(read('marked.html'), today);
  assert.strictEqual(r.method, 'marked');
  assert.deepStrictEqual(r.tasks.map(t => [t.title, t.status, t.due]), [['Plant the bulbs', 'todo', '2026-12-06'], ['Order compost', 'done', null]]);
});
test('a page with no tasks says so; a broken HQ block is reported, not guessed', () => {
  assert.strictEqual(extract(read('notes.html'), today).method, 'none');
  const b = extract(read('broken-block.html'), today);
  assert.strictEqual(b.method, 'error');
  assert.ok(/not valid JSON/.test(b.error));
});
test('status words', () => {
  assert.deepStrictEqual(['Done ✅', 'Complete', 'WIP', 'blocked by legal', 'Not started', 'cancelled', ''].map(s => normStatus(s)), ['done', 'done', 'doing', 'waiting', 'todo', 'dropped', 'todo']);
});
test('scripts and hostile markup in a dashboard are only ever read as text', () => {
  const r = extract('<table><tr><th>Task</th><th>Status</th></tr><tr><td><img src=x onerror="alert(1)">Fix <b>bug</b></td><td>todo</td></tr></table>', today);
  assert.strictEqual(r.tasks[0].title, 'Fix bug');
});
console.log(`${passed} extract tests passed`);
