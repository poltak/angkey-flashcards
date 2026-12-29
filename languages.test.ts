import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clean } from './client/languages.ts'
const zh = { language: 'zh', term: '幸福', pinyin: 'xìngfú', meaning: 'happiness' }
test('each language accepts its own fields', () => {
  assert.equal(clean({ ...zh, language: 'zh-CN', han_viet: ' hạnh phúc ' }).han_viet, 'hạnh phúc')
  assert.equal(clean({ ...zh, language: 'zh-CN' }).language, 'zh')
  assert.equal(
    clean({ language: 'vi', term: 'bình minh', meaning: 'sunrise', chu_han: '平明' }).chu_han,
    '平明',
  )
  assert.equal(clean({ language: 'id', term: 'air', meaning: 'water' }).example, '')
  assert.throws(() => clean({ language: 'id', term: 'air', meaning: 'water', pinyin: 'x' }))
  assert.throws(() => clean({ ...zh, language: 'fr' }), /vi, id or zh/)
  assert.throws(() => clean(null), /vi, id or zh/)
})
test('required fields and limits', () => {
  assert.throws(() => clean({ ...zh, pinyin: ' ' }), /Pinyin/)
  assert.throws(() => clean({ ...zh, meaning: '' }), /English/)
  assert.throws(() => clean({ ...zh, example: '我很幸福。' }), /both/)
  assert.throws(() => clean({ ...zh, term: 'x'.repeat(201) }), /Invalid term/)
})
test('hidden is a flag that defaults to off', () => {
  assert.equal(clean(zh).hidden, 0)
  assert.equal(clean({ ...zh, hidden: true }).hidden, 1)
  assert.equal(clean({ ...zh, hidden: 1 }).hidden, 1)
  for (const hidden of ['false', 2, null, []]) {
    assert.throws(() => clean({ ...zh, hidden }))
  }
})
test('text is stored in composed form', () => {
  const card = clean({ ...zh, pinyin: 'xìngfú'.normalize('NFD') })
  assert.equal(card.pinyin, 'xìngfú'.normalize('NFC'))
})
