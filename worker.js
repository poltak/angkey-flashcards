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
const tool = {
  name: 'add_word',
  description:
    'Add a Vietnamese, Indonesian or Chinese word to Angkey. For Vietnamese and Chinese, check chu_han and han_viet against Wiktionary, and leave them out if there is no reliable source.',
  inputSchema: {
    type: 'object',
    required: ['term', 'meaning', 'language', 'example'],
    additionalProperties: false,
    properties: {
      language: { type: 'string', enum: Object.keys(languages), description: describe.language },
      ...Object.fromEntries(
        Object.entries(limits).map(([name, maxLength]) => [
          name,
          { type: 'string', maxLength, description: describe[name] },
        ]),
      ),
    },
  },
}
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const columns = ['language', ...Object.keys(limits)]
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
      return ok({ tools: [tool] })
    case 'tools/call':
      if (params?.name !== tool.name) return error(-32602, 'Unknown tool')
      try {
        if (!clean(params.arguments).example) throw Error('Enter an example sentence.')
        const added = await add(db, params.arguments)
        return ok({
          content: [{ type: 'text', text: added ? 'Word added.' : 'Already in the deck.' }],
        })
      } catch (e) {
        return ok({
          isError: true,
          content: [
            { type: 'text', text: e.message.startsWith('D1') ? 'Could not save word.' : e.message },
          ],
        })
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
    if (pathname === '/api' && request.method === 'GET') {
      const { results } = await db.prepare('SELECT * FROM cards ORDER BY rowid').all()
      return reply(results.map((card) => ({ ...card, memory: JSON.parse(card.memory) })))
    }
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
    const { action, id, version, grade } = body
    try {
      if (action === 'add')
        return (await add(db, body)) ? reply(true) : reply('Already in the deck.', 409)
      if (typeof id !== 'string' || !Number.isInteger(version)) return reply('Invalid card.', 400)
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
        if (!card) return reply('Card changed. Refresh the deck.', 409)
        const memory = schedule({ memory: JSON.parse(card.memory), grade })
        statement = db
          .prepare('UPDATE cards SET memory=?,version=version+1 WHERE id=? AND version=?')
          .bind(JSON.stringify(memory), id, version)
      } else return reply('Unknown action.', 400)
      return (await statement.run()).meta.changes
        ? reply(true)
        : reply('Card changed. Refresh the deck.', 409)
    } catch (e) {
      return reply(
        e.message.startsWith('D1') ? 'Could not save. Check for duplicate words.' : e.message,
        400,
      )
    }
  },
}
