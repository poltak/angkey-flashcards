import { schedule } from './public/schedule.js'

const fields = { term: 200, meaning: 500, language: 35, example: 1000, translation: 1000 }
const tool = {
  name: 'add_word',
  description:
    'Add a word to Angkey. Use a BCP 47 language code for the term, e.g. vi. Include an example and its translation when available.',
  inputSchema: {
    type: 'object',
    required: ['term', 'meaning', 'language'],
    additionalProperties: false,
    properties: Object.fromEntries(
      Object.entries(fields).map(([name, maxLength]) => [name, { type: 'string', maxLength }]),
    ),
  },
}
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
function values(input) {
  const data = Object.entries(fields).map(([field, limit]) => {
    const value = input?.[field] ?? ''
    if (typeof value !== 'string' || value.length > limit) throw Error('Invalid ' + field)
    return value.trim().normalize()
  })
  if (!data[0] || !data[1]) throw Error('Enter a word and meaning.')
  try {
    data[2] = new Intl.Locale(data[2]).toString()
  } catch {
    throw Error('Use a language code such as vi or es.')
  }
  return data
}
async function add(db, input) {
  const result = await db
    .prepare(
      'INSERT INTO cards(id,term,meaning,language,example,translation) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',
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
            'UPDATE cards SET term=?,meaning=?,language=?,example=?,translation=?,version=version+1 WHERE id=? AND version=?',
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
