// The app and the Worker share these definitions, so both apply the same card rules.
export const languages = {
  vi: {
    name: 'Vietnamese',
    voice: 'vi-VN',
    fields: {
      term: 'Vietnamese',
      meaning: 'English',
      chu_han: 'Chữ Hán / Nôm',
      example: 'Example sentence',
    },
  },
  id: {
    name: 'Indonesian',
    voice: 'id-ID',
    fields: { term: 'Indonesian', meaning: 'English', example: 'Example sentence' },
  },
  zh: {
    name: 'Chinese',
    voice: 'zh-CN',
    fields: {
      term: 'Hanzi',
      pinyin: 'Pinyin',
      han_viet: 'Hán Việt',
      meaning: 'English',
      example: 'Example sentence in Hanzi',
      example_pinyin: 'Example sentence in pinyin',
    },
  },
}
export const limits = {
  term: 200,
  meaning: 500,
  pinyin: 400,
  han_viet: 200,
  chu_han: 200,
  example: 1000,
  example_pinyin: 3000,
}
export const required = ['term', 'meaning', 'pinyin']
export function clean(input) {
  const code = String(input?.language ?? '')
    .toLowerCase()
    .split('-')[0]
  if (!Object.hasOwn(languages, code)) throw Error('Use the language code vi, id or zh.')
  const { name, fields } = languages[code]
  const { hidden = 0 } = input
  if (![0, 1, false, true].includes(hidden)) throw Error('Invalid hidden')
  const card = { language: code, hidden: Number(hidden) }
  for (const [field, limit] of Object.entries(limits)) {
    const value = input[field] ?? ''
    if (typeof value !== 'string' || value.length > limit) throw Error('Invalid ' + field)
    card[field] = value.trim().normalize()
    if (card[field] && !fields[field]) throw Error(`${name} cards have no ${field} field.`)
    if (!card[field] && fields[field] && required.includes(field))
      throw Error(`Enter the ${fields[field]} field.`)
  }
  if (code === 'zh' && !card.example !== !card.example_pinyin)
    throw Error('Enter the example sentence in both Hanzi and pinyin.')
  return card
}
