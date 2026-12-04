// Tests the optional Claude reader against a stand-in for the Anthropic library (no network, no key).
const assert = require('assert');
const sdkPath = require.resolve('@anthropic-ai/sdk');
let calls = [], mode = 'ok';
class BadRequestError extends Error {}
class FakeAnthropic {
  constructor(opts) { this.opts = opts; const self = this;
    this.messages = { create: async p => { calls.push(['plain', p]); return answer(); } };
    this.beta = { messages: { create: async p => { calls.push(['beta', p]); if (mode === 'no-beta') throw new BadRequestError('unknown field'); return answer(); } } };
  }
}
FakeAnthropic.BadRequestError = BadRequestError;
const answer = () => mode === 'refusal' ? { stop_reason: 'refusal', content: [] } : { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ tasks: [{ title: 'Finish chapter 3', status: 'todo', due: '2026-12-11', priority: '', notes: '' }] }) }] };
require.cache[sdkPath] = { id: sdkPath, filename: sdkPath, loaded: true, exports: FakeAnthropic };
const { readWithClaude, MODEL } = require('../src/reader-ai');

(async () => {
  console.log('claude reader');
  const t = await readWithClaude('k', 'Reading notes', 'Finish chapter 3 next week.', '2026-12-04');
  assert.deepStrictEqual(t, [{ title: 'Finish chapter 3', status: 'todo', due: '2026-12-11', priority: '', notes: '' }]);
  const [kind, p] = calls[0];
  assert.strictEqual(kind, 'beta');
  assert.strictEqual(p.model, MODEL);
  assert.strictEqual(p.output_config.format.type, 'json_schema');
  assert.ok(p.messages[0].content.includes('Reading notes') && p.messages[0].content.includes('Finish chapter 3'));
  console.log('  ✓ sends the page text with a strict JSON format and reads the tasks back');
  calls = []; mode = 'no-beta';
  await readWithClaude('k', 'x', 'y', '2026-12-04');
  assert.deepStrictEqual(calls.map(c => c[0]), ['beta', 'plain']);
  console.log('  ✓ falls back to a plain request if the account does not support fallbacks');
  mode = 'refusal';
  assert.deepStrictEqual(await readWithClaude('k', 'x', 'y', '2026-12-04'), []);
  console.log('  ✓ a declined request gives no tasks instead of an error');
  calls = []; mode = 'ok';
  await readWithClaude('k', 'x', 'z'.repeat(200000), '2026-12-04');
  assert.ok(calls[0][1].messages[0].content.length < 151000 && calls[0][1].messages[0].content.includes('this is the first part'));
  console.log('  ✓ very long pages are cut at 150,000 characters, and Claude is told so');
  console.log('4 claude reader tests passed');
})().catch(e => { console.error(e); process.exit(1); });
