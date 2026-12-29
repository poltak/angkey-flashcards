// The app and the Worker share these definitions, so both apply the same card rules.
export type LanguageCode = 'vi' | 'id' | 'zh'
export type Field = keyof typeof limits
export type CardFields = Record<Field, string> & { language: LanguageCode; hidden: number }
interface Language {
  name: string
  voice: string
  fields: Partial<Record<Field, string>>
}
export const languages: Record<LanguageCode, Language> = {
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
export const fieldNames = Object.keys(limits) as Field[]
export const isLanguage = (code: string): code is LanguageCode => Object.hasOwn(languages, code)
export const required: Field[] = ['term', 'meaning', 'pinyin']
export function clean(value: unknown): CardFields {
  const input = (value ?? {}) as Record<string, unknown>
  const code =
    String(input.language ?? '')
      .toLowerCase()
      .split('-')[0] ?? ''
  if (!isLanguage(code)) {
    throw Error('Use the language code vi, id or zh.')
  }
  const { name, fields } = languages[code]
  const { hidden = 0 } = input
  if (!([0, 1, false, true] as unknown[]).includes(hidden)) {
    throw Error('Invalid hidden')
  }
  const card = { language: code, hidden: Number(hidden) } as CardFields
  for (const field of fieldNames) {
    const text = input[field] ?? ''
    if (typeof text !== 'string' || text.length > limits[field]) {
      throw Error('Invalid ' + field)
    }
    card[field] = text.trim().normalize()
    if (card[field] && !fields[field]) {
      throw Error(`${name} cards have no ${field} field.`)
    }
    if (!card[field] && fields[field] && required.includes(field)) {
      throw Error(`Enter the ${fields[field]} field.`)
    }
  }
  if (code === 'zh' && !card.example !== !card.example_pinyin) {
    throw Error('Enter the example sentence in both Hanzi and pinyin.')
  }
  return card
}
