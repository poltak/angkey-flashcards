import { clean, languages, limits } from './public/languages.js'
import { schedule } from './public/schedule.js'

const describe = {
  language: 'Language of the term: vi, id or zh.',
  term: 'The word or phrase. For zh, write it in Hanzi.',
  meaning: 'English meaning.',
  pinyin: 'zh only, required. Pinyin with tone marks.',
  han_viet: 'zh only. Sino-Vietnamese reading of the Hanzi, e.g. hạnh phúc for 幸福.',
  chu_han:
    'vi only. Chinese characters for the Sino-Vietnamese parts of the term, e.g. 平明 for bình minh. Chữ Nôm for native words is optional.',
  example: 'Example sentence in the language of the term. For zh, write it in Hanzi.',
  example_pinyin: 'zh only, required with example. Pinyin of the example sentence.',
}
const text = Object.fromEntries(
  Object.entries(limits).map(([name, maxLength]) => [
    name,
    { type: 'string', maxLength, description: describe[name] },
  ]),
)
const language = {
  type: 'string',
  enum: Object.keys(languages),
  description: describe.language,
}
const id = { type: 'string', description: 'Card id from list_words.' }
const statuses = ['new', 'due', 'scheduled', 'hidden']
const status = ({ hidden, memory }) =>
  hidden ? 'hidden' : !memory.due ? 'new' : memory.due <= Date.now() ? 'due' : 'scheduled'
const define = (name, description, properties, required, annotations) => ({
  name,
  description,
  annotations,
  inputSchema: { type: 'object', required, additionalProperties: false, properties },
})
const tools = [
  define(
    'add_word',
    'Add a Vietnamese, Indonesian or Chinese word to Angkey. For Vietnamese and Chinese, check chu_han and han_viet against Wiktionary, and leave them out if there is no reliable source.',
    { language, ...text },
    ['term', 'meaning', 'language', 'example'],
    { destructiveHint: false },
  ),
  define(
    'list_words',
    'List or search the cards in Angkey, with their ids, fields and review status. Results come in pages. Use offset to read past the limit.',
    {
      language,
      query: { type: 'string', description: 'Text to find in any card field.' },
      status: { type: 'string', enum: statuses },
      limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    [],
    { readOnlyHint: true },
  ),
  define(
    'update_word',
    'Change fields of a card. Fields you leave out keep their value, and an empty string clears an optional field. Set hidden to true to keep the card out of reviews, or false to bring it back. The review schedule does not change.',
    { id, language, ...text, hidden: { type: 'boolean' } },
    ['id'],
    { destructiveHint: true, idempotentHint: true },
  ),
  define(
    'delete_word',
    'Permanently delete a card and its review history. Use this only when the user asks for deletion. To stop reviews of a card, hide it with update_word.',
    { id },
    ['id'],
    { destructiveHint: true },
  ),
  define(
    'review_word',
    "Record the user's recall of a card and schedule its next review. Use this only for a real answer from the user. There is no undo.",
    {
      id,
      grade: {
        type: 'integer',
        minimum: 1,
        maximum: 4,
        description: '1 Again (forgot), 2 Hard, 3 Good, 4 Easy.',
      },
    },
    ['id', 'grade'],
    { destructiveHint: true },
  ),
]
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const columns = ['language', 'hidden', ...Object.keys(limits)]
const values = (input) => {
  const card = clean(input)
  return columns.map((column) => card[column])
}
async function add(db, input) {
  const result = await db
    .prepare(
      `INSERT INTO cards(id,${columns}) VALUES(?${',?'.repeat(columns.length)}) ON CONFLICT DO NOTHING`,
    )
    .bind(crypto.randomUUID(), ...values(input))
    .run()
  return result.meta.changes > 0
}
const parse = (card) => ({ ...card, memory: JSON.parse(card.memory) })
async function all(db) {
  const { results } = await db.prepare('SELECT * FROM cards ORDER BY rowid').all()
  return results.map(parse)
}
// Returns false if the card is gone or its version changed.
async function change(db, body) {
  const { action, id, version, grade } = body
  if (typeof id !== 'string' || !Number.isInteger(version)) throw Error('Invalid card.')
  let statement
  if (action === 'delete')
    statement = db.prepare('DELETE FROM cards WHERE id=? AND version=?').bind(id, version)
  else if (action === 'edit')
    statement = db
      .prepare(
        `UPDATE cards SET ${columns.map((c) => c + '=?')},version=version+1 WHERE id=? AND version=?`,
      )
      .bind(...values(body), id, version)
  else if (action === 'review') {
    const card = await db
      .prepare('SELECT memory FROM cards WHERE id=? AND version=?')
      .bind(id, version)
      .first()
    if (!card) return false
    const memory = schedule({ memory: JSON.parse(card.memory), grade })
    statement = db
      .prepare('UPDATE cards SET memory=?,version=version+1 WHERE id=? AND version=?')
      .bind(JSON.stringify(memory), id, version)
  } else throw Error('Unknown action.')
  return (await statement.run()).meta.changes > 0
}
const failure = (e) =>
  e.message.startsWith('D1') ? 'Could not save. Check for duplicate words.' : e.message
const time = (value) => (value ? new Date(value).toISOString() : null)
const present = (card) => ({
  id: card.id,
  language: card.language,
  ...Object.fromEntries(
    Object.keys(languages[card.language]?.fields ?? limits).map((field) => [field, card[field]]),
  ),
  status: status(card),
  due: time(card.memory.due),
  last_review: time(card.memory.last),
})
async function list(db, { language, query = '', status: wanted, limit = 50, offset = 0 }) {
  if (language !== undefined && !Object.hasOwn(languages, language))
    throw Error('Use the language code vi, id or zh.')
  if (wanted !== undefined && !statuses.includes(wanted)) throw Error('Invalid status')
  if (typeof query !== 'string') throw Error('Invalid query')
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw Error('Invalid limit')
  if (!Number.isInteger(offset) || offset < 0) throw Error('Invalid offset')
  const needle = query.trim().normalize().toLowerCase()
  const found = (await all(db)).filter(
    (card) =>
      (!language || card.language === language) &&
      (!wanted || status(card) === wanted) &&
      Object.keys(limits).some((field) => card[field].toLowerCase().includes(needle)),
  )
  return { total: found.length, words: found.slice(offset, offset + limit).map(present) }
}
const actions = { update_word: 'edit', delete_word: 'delete', review_word: 'review' }
async function call(db, name, input) {
  if (name === 'add_word') {
    if (!clean(input).example) throw Error('Enter an example sentence.')
    return (await add(db, input)) ? 'Word added.' : 'Already in the deck.'
  }
  if (name === 'list_words') return JSON.stringify(await list(db, input))
  const find = () =>
    db
      .prepare('SELECT * FROM cards WHERE id=?')
      .bind(String(input.id ?? ''))
      .first()
  const card = await find()
  if (!card) throw Error('No card has this id. Find the id with list_words.')
  const { id, version } = card
  if (!(await change(db, { ...card, ...input, action: actions[name], id, version })))
    throw Error('The card changed at the same time. Try again.')
  return name === 'delete_word' ? 'Word deleted.' : JSON.stringify(present(parse(await find())))
}
async function mcp(db, body) {
  const { id, method, params } = body
  const rpc = { jsonrpc: '2.0', id: id ?? null }
  const ok = (result) => reply({ ...rpc, result })
  const error = (code, message) => reply({ ...rpc, error: { code, message } })
  if (body.jsonrpc !== '2.0' || typeof method !== 'string') return error(-32600, 'Invalid request')
  if (id === undefined) return new Response(null, { status: 202 })
  switch (method) {
    case 'initialize': {
      const version = params?.protocolVersion
      return ok({
        protocolVersion: ['2025-03-26', '2025-06-18', '2025-11-25'].includes(version)
          ? version
          : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'angkey', version: '1.0.0' },
      })
    }
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools })
    case 'tools/call':
      if (!tools.some((tool) => tool.name === params?.name)) return error(-32602, 'Unknown tool')
      try {
        const text = await call(db, params.name, params.arguments ?? {})
        return ok({ content: [{ type: 'text', text }] })
      } catch (e) {
        return ok({ isError: true, content: [{ type: 'text', text: failure(e) }] })
      }
    default:
      return error(-32601, 'Method not found')
  }
}
export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url)
    if (!['/api', '/mcp'].includes(pathname)) return new Response(null, { status: 404 })
    const source = request.headers.get('Origin')
    if (source && source !== origin) return reply('Forbidden', 403)
    const key = pathname === '/mcp' ? env.AGENT_KEY : env.DECK_KEY
    if (!key || request.headers.get('Authorization') !== 'Bearer ' + key)
      return reply('Check your deck key.', 401)
    const db = env.DB
    if (pathname === '/api' && request.method === 'GET') return reply(await all(db))
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const raw = await request.text()
    if (raw.length > 16000) return reply('Request too large.', 413)
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return reply('Invalid JSON', 400)
    }
    if (!body || typeof body !== 'object') return reply('Invalid request', 400)
    if (pathname === '/mcp') return mcp(db, body)
    try {
      if (body.action === 'add')
        return (await add(db, body)) ? reply(true) : reply('Already in the deck.', 409)
      return (await change(db, body)) ? reply(true) : reply('Card changed. Refresh the deck.', 409)
    } catch (e) {
      return reply(failure(e), 400)
    }
  },
}
