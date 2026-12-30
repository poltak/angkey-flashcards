// Run against the local Wrangler instance. Delete only the unique card created by this test.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import type { CardFields } from './client/languages.ts'
import type { Memory } from './client/schedule.ts'
type Card = CardFields & { id: string; version: number; memory: Memory }
interface RpcResult {
  capabilities: { tools?: object }
  tools: { name: string }[]
  content: [{ text: string }]
  isError?: boolean
}
// The fields that the tools return. Each tool fills in only some of them.
interface ToolResult {
  error: string
  total: number
  words: { id: string }[]
  status: string
  meaning: string
  pinyin: string
  due: string
}
const { DECK_KEY, AGENT_KEY } = JSON.parse(readFileSync('.private/secrets.json', 'utf8'))
const url = process.argv[2] || 'http://127.0.0.1:8791'
const api = (path: string, key: string, body?: object) =>
  fetch(url + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  })
assert.equal((await api('/api', AGENT_KEY)).status, 401)
assert.equal((await api('/mcp', DECK_KEY, {})).status, 401)
const rpc = async (method: string, params?: object) => {
  const response = await api('/mcp', AGENT_KEY, { jsonrpc: '2.0', id: 1, method, params })
  return ((await response.json()) as { result: RpcResult }).result
}
assert.ok((await rpc('initialize', {})).capabilities.tools)
assert.deepEqual(
  (await rpc('tools/list')).tools.map((tool) => tool.name),
  ['add_word', 'list_words', 'update_word', 'delete_word', 'review_word'],
)
const call = async (name: string, args: object): Promise<ToolResult> => {
  const { content, isError } = await rpc('tools/call', { name, arguments: args })
  return JSON.parse(isError ? JSON.stringify({ error: content[0].text }) : content[0].text)
}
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
const find = async () =>
  ((await (await api('/api', DECK_KEY)).json()) as Card[]).find((c) => c.term === term)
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
  assert.ok(card)
  for (const [field, value] of Object.entries(params.arguments)) {
    assert.equal(card[field as keyof Card], value)
  }
  const edit = { ...card, action: 'edit', han_viet: 'nễ hảo' }
  assert.equal((await api('/api', DECK_KEY, edit)).status, 200)
  assert.equal((await find())?.han_viet, 'nễ hảo')
  const review = { action: 'review', id: card.id, version: 1, grade: 3 }
  assert.equal((await api('/api', DECK_KEY, review)).status, 200)
  assert.equal((await api('/api', DECK_KEY, review)).status, 409)
  const reviewed = await find()
  assert.ok((reviewed?.memory.due ?? 0) > Date.now())
  const badUndo = { action: 'undo', id: card.id, version: reviewed?.version, memory: { s: 0 } }
  assert.equal((await api('/api', DECK_KEY, badUndo)).status, 400)
  const undo = { action: 'undo', id: card.id, version: reviewed?.version, memory: {} }
  assert.equal((await api('/api', DECK_KEY, undo)).status, 200)
  assert.equal((await api('/api', DECK_KEY, undo)).status, 409)
  assert.deepEqual((await find())?.memory, {})
  const reReviewed = await find()
  assert.equal(
    (await api('/api', DECK_KEY, { action: 'review', id: card.id, version: reReviewed?.version, grade: 3 }))
      .status,
    200,
  )
  const search = (filter: object) => call('list_words', { query: term, ...filter })
  const listed = await search({ language: 'zh', status: 'scheduled' })
  assert.equal(listed.total, 1)
  assert.equal(listed.words[0]?.id, card.id)
  assert.equal((await search({ language: 'vi' })).total, 0)
  assert.equal((await search({ offset: 1 })).words.length, 0)
  assert.ok((await search({ limit: 0 })).error)
  const memory = (await find())?.memory
  assert.ok(memory)
  const hidden = await call('update_word', { id: card.id, meaning: 'hi', hidden: true })
  assert.deepEqual([hidden.status, hidden.meaning, hidden.pinyin], ['hidden', 'hi', 'nǐ hǎo'])
  assert.deepEqual((await find())?.memory, memory)
  assert.equal((await search({ status: 'hidden' })).total, 1)
  assert.equal(
    (await call('update_word', { id: card.id, hidden: false, version: 0, memory: '{}' })).status,
    'scheduled',
  )
  assert.deepEqual((await find())?.memory, memory)
  assert.match((await call('update_word', { id: card.id, pinyin: '' })).error, /Pinyin/)
  assert.match((await call('review_word', { id: card.id, grade: 5 })).error, /rating/)
  const again = await call('review_word', { id: card.id, grade: 1 })
  assert.ok(Date.parse(again.due) < Date.now() + 120000)
  assert.match((await call('delete_word', { id: 'missing' })).error, /No card/)
  assert.match(
    (await rpc('tools/call', { name: 'delete_word', arguments: { id: card.id } })).content[0].text,
    /deleted/,
  )
  assert.equal(await find(), undefined)
} finally {
  const card = await find()
  if (card) {
    assert.ok(
      (await api('/api', DECK_KEY, { action: 'delete', id: card.id, version: card.version })).ok,
    )
  }
}
console.log('Local D1 and MCP checks passed.')
