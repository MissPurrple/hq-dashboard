// Optional: Claude reads a dashboard HQ couldn't understand by itself. Only with your own Anthropic key,
// and only when that dashboard has changed since the last read (results are cached by content).
const Anthropic = require('@anthropic-ai/sdk');
const MODEL = 'claude-opus-5-5';
const LIMIT = 150000; // characters of page text sent at most

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['tasks'],
  properties: { tasks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'status', 'due', 'priority', 'notes'],
    properties: { title: { type: 'string' }, status: { type: 'string', enum: ['todo', 'doing', 'waiting', 'done'] }, due: { type: 'string' }, priority: { type: 'string' }, notes: { type: 'string' } } } } }
};

async function readWithClaude(apiKey, name, text, today) {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 120000 });
  const truncated = text.length > LIMIT;
  const params = {
    model: MODEL, max_tokens: 8000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: `This is the text of a personal dashboard called "${name}". Today is ${today}.
List the actionable tasks it contains: things to do, in progress, waiting, or done. Use the dashboard's own words for titles (short).
due: YYYY-MM-DD or empty. priority: P0-P3 or empty. notes: one short line or empty. Don't invent tasks that aren't there.${truncated ? '\n(The page was long; this is the first part.)' : ''}

${text.slice(0, LIMIT)}` }]
  };
  let res;
  try { res = await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }); }
  catch (e) { if (e instanceof Anthropic.BadRequestError) res = await client.messages.create(params); else throw e; }
  if (res.stop_reason === 'refusal') return [];
  const json = JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''));
  return Array.isArray(json.tasks) ? json.tasks : [];
}

module.exports = { readWithClaude, MODEL };
