// Run against the local Wrangler instance. Delete only the unique card created by this test.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const { DECK_KEY, AGENT_KEY } = JSON.parse(readFileSync('.private/secrets.json', 'utf8'))
const url = process.argv[2] || 'http://127.0.0.1:8791'
const api = (path, key, body) =>
  fetch(url + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
assert.equal((await api('/api', AGENT_KEY)).status, 401)
assert.equal((await api('/mcp', DECK_KEY, {})).status, 401)
const rpc = async (method, params) =>
  (await (await api('/mcp', AGENT_KEY, { jsonrpc: '2.0', id: 1, method, params })).json()).result
assert.ok((await rpc('initialize', {})).capabilities.tools)
assert.equal((await rpc('tools/list')).tools[0].name, 'add_word')
const term = crypto.randomUUID()
const params = {
  name: 'add_word',
  arguments: {
    term,
    meaning: 'hello',
    language: 'zh',
    pinyin: 'nǐ hǎo',
    han_viet: 'nhĩ hảo',
    example: '你好！',
    example_pinyin: 'Nǐ hǎo!',
  },
}
const find = async () => (await (await api('/api', DECK_KEY)).json()).find((c) => c.term === term)
try {
  assert.match((await rpc('tools/call', params)).content[0].text, /Word added/)
  assert.match((await rpc('tools/call', params)).content[0].text, /Already/)
  const wrong = { ...params, arguments: { ...params.arguments, language: 'id' } }
  assert.ok((await rpc('tools/call', wrong)).isError)
  const bare = { ...params.arguments, example: '', example_pinyin: '' }
  assert.match(
    (await rpc('tools/call', { ...params, arguments: bare })).content[0].text,
    /example sentence/,
  )
  const card = await find()
  for (const [field, value] of Object.entries(params.arguments)) assert.equal(card[field], value)
  const edit = { ...card, action: 'edit', han_viet: 'nễ hảo' }
  assert.equal((await api('/api', DECK_KEY, edit)).status, 200)
  assert.equal((await find()).han_viet, 'nễ hảo')
  const review = { action: 'review', id: card.id, version: 1, grade: 3 }
  assert.equal((await api('/api', DECK_KEY, review)).status, 200)
  assert.equal((await api('/api', DECK_KEY, review)).status, 409)
  assert.ok((await find()).memory.due > Date.now())
} finally {
  const card = await find()
  if (card)
    assert.ok(
      (await api('/api', DECK_KEY, { action: 'delete', id: card.id, version: card.version })).ok,
    )
}
console.log('Local D1 and MCP checks passed.')
