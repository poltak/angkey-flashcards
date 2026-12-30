import {
  clean,
  isLanguage,
  languages,
  limits,
  required,
  type CardFields,
  type Field,
  type LanguageCode,
} from './languages.ts'
import { schedule, studyQueue, type CardMemory, type Grade } from './schedule.ts'
// Practice cards have only the fields that were filled in, and no version.
type Word = Partial<CardFields> & Pick<CardFields, 'term' | 'meaning'>
type Card = Word & {
  id: string | number
  language: LanguageCode
  version?: number
  memory: CardMemory
}
type Target = Partial<Pick<Card, 'id' | 'version'>>
type Change = Target &
  (
    | ({ action: 'add' | 'edit' } & Word & Pick<Card, 'language'>)
    | { action: 'delete' }
    | { action: 'review'; grade: number }
    | { action: 'undo'; memory: CardMemory }
  )
interface UndoEntry {
  id: Card['id']
  memory: CardMemory
}
const find = <T extends HTMLElement>(selector: string, root: ParentNode = document) =>
  root.querySelector<T>(selector)
function $<T extends HTMLElement>(selector: string, root?: ParentNode) {
  const el = find<T>(selector, root)
  if (!el) {
    throw Error('Missing element ' + selector)
  }
  return el
}
const main = $('main'),
  editor = $<HTMLDialogElement>('#editor'),
  prefs = $<HTMLDialogElement>('#prefs'),
  form = $<HTMLFormElement>('#word')
const input = (field: Field) => form.elements.namedItem(field) as HTMLInputElement
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const icons = {
  study: 'M3 6h14v15H3z M7 3h14v14',
  library: 'M4 4v16M9 4v16M14 5l5 15',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z',
  edit: 'M4 16L16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
  sound: 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
}
const icon = (name: keyof typeof icons) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`
for (const name of ['study', 'library', 'settings'] as const) {
  $('#' + name).insertAdjacentHTML('afterbegin', icon(name))
}
const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const sample = (language: LanguageCode, terms: Word[]) =>
  terms.map((card) => ({ ...card, language, memory: {} }))
const samples = [
  ...sample('vi', [
    {
      term: 'bình minh',
      meaning: 'sunrise',
      chu_han: '平明',
      example: 'Chúng tôi thức dậy lúc bình minh.',
    },
    { term: 'dòng sông', meaning: 'river', example: 'Dòng sông chảy qua thành phố.' },
    { term: 'thư viện', meaning: 'library', chu_han: '書院', example: 'Tôi học ở thư viện.' },
  ]),
  ...sample('id', [
    { term: 'matahari', meaning: 'sun', example: 'Matahari terbit di timur.' },
    { term: 'sungai', meaning: 'river', example: 'Sungai ini sangat panjang.' },
    { term: 'perpustakaan', meaning: 'library', example: 'Saya belajar di perpustakaan.' },
  ]),
  ...sample('zh', [
    {
      term: '幸福',
      pinyin: 'xìngfú',
      han_viet: 'hạnh phúc',
      meaning: 'happiness; happy',
      example: '他们过得很幸福。',
      example_pinyin: 'Tāmen guò de hěn xìngfú.',
    },
    {
      term: '学生',
      pinyin: 'xuésheng',
      han_viet: 'học sinh',
      meaning: 'student',
      example: '我是学生。',
      example_pinyin: 'Wǒ shì xuésheng.',
    },
    {
      term: '河',
      pinyin: 'hé',
      han_viet: 'hà',
      meaning: 'river',
      example: '这条河很长。',
      example_pinyin: 'Zhè tiáo hé hěn cháng.',
    },
  ]),
].map((card, id) => ({ ...card, id }))
const key: string | undefined = localStorage.deckKey
let cards: Card[] = key
  ? JSON.parse(localStorage.snapshot || '[]')
  : (JSON.parse(localStorage.practice || 'null') ?? samples)
// Practice decks saved by earlier versions can hold regional codes such as zh-CN.
cards = cards.map((card) => ({ ...card, language: card.language.split('-')[0] as LanguageCode }))
const savedSection: string = localStorage.section ?? ''
let section: LanguageCode = isLanguage(savedSection) ? savedSection : 'vi'
const history: Record<LanguageCode, UndoEntry[]> = { vi: [], id: [], zh: [] }
let library = false,
  revealed = false,
  editing: Card | undefined,
  busy = false,
  offline = false,
  timer: number | undefined,
  lastSpoken: Card['id'] | undefined,
  pinned: Card['id'] | undefined
const options = ['direction', 'examples', 'audio', 'ratings', 'limit']
for (const name of options) {
  const el = $<HTMLSelectElement | HTMLInputElement>('#' + name)
  el.value = localStorage[name] || el.value
  el.addEventListener('change', () => {
    if (el instanceof HTMLInputElement && !el.checkValidity()) {
      el.value = el.defaultValue
    }
    localStorage[name] = el.value
    revealed = false
    pinned = undefined
    render()
  })
}
function notice(text: string) {
  const el = $('#notice')
  ;(document.querySelector('dialog[open]') || document.body).append(el)
  el.textContent = text
  el.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (el.hidden = true), 4500)
}
async function api(data?: Change | null, token = key) {
  const response = await fetch('/api', {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  const result = await response.json()
  if (!response.ok) {
    throw Error(result)
  }
  return result
}
async function refresh() {
  if (!key || busy) {
    return
  }
  const token = key
  try {
    const fresh = await api(null, token)
    if (token !== key || busy) {
      return
    }
    if (JSON.stringify(fresh) !== JSON.stringify(cards) || offline) {
      cards = fresh
      localStorage.snapshot = JSON.stringify(cards)
      offline = false
      revealed = false
      render()
    }
  } catch (e) {
    offline = true
    render()
    notice(message(e))
  }
}
function speak(card: Card) {
  if (!window.speechSynthesis) {
    return notice('This browser cannot play speech.')
  }
  const voice = new SpeechSynthesisUtterance(card.term)
  const { name, voice: locale } = languages[card.language]
  voice.lang = locale
  voice.rate = 0.9
  voice.addEventListener('error', (e) => {
    if (!['interrupted', 'canceled'].includes(e.error)) {
      notice('Check that your device has a ' + name + ' voice.')
    }
  })
  speechSynthesis.cancel()
  speechSynthesis.speak(voice)
}
function settings() {
  $('#connect').hidden = !!key
  $('#disconnect').hidden = !key
  $('#connection').textContent = key
    ? 'Connected to Cloudflare. Use the same key on your other devices.'
    : 'Practice words stay on this device. Connect to open your separate Cloudflare deck.'
  prefs.showModal()
}
$('#settings').addEventListener('click', settings)
$('#connect').addEventListener('submit', async (e) => {
  e.preventDefault()
  const token = $<HTMLInputElement>('#connect input').value.trim()
  try {
    const fresh = await api(null, token)
    localStorage.deckKey = token
    localStorage.snapshot = JSON.stringify(fresh)
    location.reload()
  } catch (error) {
    notice(message(error))
  }
})
$('#disconnect').addEventListener('click', () => {
  localStorage.removeItem('deckKey')
  localStorage.removeItem('snapshot')
  location.reload()
})
for (const button of document.querySelectorAll<HTMLElement>('.close')) {
  button.addEventListener('click', () => button.closest('dialog')?.close())
}
function edit(card?: Card) {
  editing = card
  const { name, fields } = languages[section]
  $('#word h2').textContent = `${card ? 'Edit' : 'Add'} ${name} word`
  $('#fields').innerHTML = (Object.entries(fields) as [Field, string][])
    .map(([field, label]) => {
      const attributes = `name="${field}" maxlength="${limits[field]}"`
      const control = field.startsWith('example')
        ? `<textarea ${attributes} rows="2"></textarea>`
        : `<input ${attributes} ${required.includes(field) ? 'required' : ''} ${field === 'term' ? 'autofocus' : ''} />`
      return `<label>${label}${control}</label>`
    })
    .join('')
  $('#remove').hidden = !card
  $('#hiding').hidden = !card
  $<HTMLInputElement>('#hide').checked = !!card?.hidden
  if (card) {
    for (const field of Object.keys(fields) as Field[]) {
      input(field).value = card[field] ?? ''
    }
  }
  editor.showModal()
}
$('#add').addEventListener('click', () => edit())
form.addEventListener('submit', (e) => {
  e.preventDefault()
  let data
  try {
    data = clean({
      ...Object.fromEntries(new FormData(form)),
      language: section,
      hidden: $<HTMLInputElement>('#hide').checked,
    })
  } catch (error) {
    return notice(message(error))
  }
  save({ ...data, action: editing ? 'edit' : 'add', id: editing?.id, version: editing?.version })
})
const lookup = $<HTMLAnchorElement>('#lookup')
lookup.addEventListener('click', () => {
  const word = encodeURIComponent(input('term').value.trim())
  lookup.href = `https://en.wiktionary.org/wiki/${word}#${languages[section].name}`
})
const remove = ({ term, id, version }: Card) =>
  confirm(`Delete ${term} and its review history?`) && save({ action: 'delete', id, version })
$('#remove').addEventListener('click', () => editing && remove(editing))
async function save(data: Change) {
  if (busy) {
    return
  }
  busy = true
  try {
    const previous = data.id !== undefined ? cards.find((c) => c.id === data.id) : undefined
    if (key) {
      await api(data)
    }
    let next = cards.slice()
    if (data.action === 'review') {
      const { grade } = data
      next = next.map((c) =>
        c.id === data.id
          ? {
              ...c,
              memory: schedule({ memory: c.memory, grade }),
              ...(c.version !== undefined && { version: c.version + 1 }),
            }
          : c,
      )
    } else if (data.action === 'undo') {
      next = next.map((c) =>
        c.id === data.id
          ? {
              ...c,
              memory: data.memory,
              ...(c.version !== undefined && { version: c.version + 1 }),
            }
          : c,
      )
    } else if (data.action === 'delete') {
      next = next.filter((c) => c.id !== data.id)
    } else {
      const { action, id, ...fields } = data
      if (
        !key &&
        cards.some(
          (c) =>
            c.id !== id &&
            c.term === fields.term &&
            c.meaning === fields.meaning &&
            c.language === fields.language,
        )
      ) {
        throw Error('Already in the deck.')
      }
      if (action === 'add') {
        next.push({ ...fields, id: crypto.randomUUID(), memory: {} })
      } else {
        next = next.map((c) =>
          c.id === id
            ? { ...c, ...fields, ...(c.version !== undefined && { version: c.version + 1 }) }
            : c,
        )
      }
    }
    if (key) {
      try {
        next = await api()
        offline = false
      } catch {
        offline = true
        notice('Saved. Reconnect to refresh the deck.')
      }
    }
    if (data.action === 'review' && previous) {
      history[previous.language].push({ id: previous.id, memory: { ...previous.memory } })
      pinned = undefined
    } else if (data.action === 'undo' && previous) {
      history[previous.language].pop()
      pinned = previous.id
      lastSpoken = undefined
    } else if (data.action === 'delete' && previous) {
      history[previous.language] = history[previous.language].filter((e) => e.id !== data.id)
      pinned = undefined
    } else {
      pinned = undefined
    }
    localStorage[key ? 'snapshot' : 'practice'] = JSON.stringify(next)
    cards = next
    editor.close()
    revealed = false
    render()
    if (data.action === 'add') {
      notice('Word added.')
    }
  } catch (error) {
    notice(message(error))
  } finally {
    busy = false
  }
}
async function undo() {
  if (busy) {
    return
  }
  const stack = history[section]
  while (stack.length) {
    const entry = stack.at(-1)!
    const card = cards.find((c) => c.id === entry.id && c.language === section)
    if (!card) {
      stack.pop()
      continue
    }
    await save({ action: 'undo', id: card.id, version: card.version, memory: entry.memory })
    return
  }
  render()
}
const inSection = (code = section) => cards.filter((c) => c.language === code)
const due = (code?: LanguageCode) =>
  studyQueue({ cards: inSection(code), limit: Number($<HTMLInputElement>('#limit').value) })
const when = (time: number) =>
  new Date(time).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
function list() {
  const query = $<HTMLInputElement>('#search').value.toLowerCase()
  const matches = inSection().filter((c) =>
    [c.term, c.pinyin, c.han_viet, c.chu_han, c.meaning].join(' ').toLowerCase().includes(query),
  )
  $('#entries').innerHTML =
    matches
      .map(
        (c) =>
          `<div class="entry"><button class="word"><span><span lang="${c.language}">${escape(c.term)}</span><small>${escape([c.pinyin, c.meaning].filter(Boolean).join(' · '))}</small></span><small>${c.hidden ? 'Hidden' : !c.memory.due ? 'New' : c.memory.due <= Date.now() ? 'Due' : when(c.memory.due)}</small></button><button class="hide">${c.hidden ? 'Unhide' : 'Hide'}</button><button class="delete">Delete</button></div>`,
      )
      .join('') || '<p>No words found.</p>'
  document.querySelectorAll('.entry').forEach((el, i) => {
    const card = matches[i]
    if (!card) {
      return
    }
    const word = $('.word', el),
      hide = $('.hide', el),
      del = $('.delete', el)
    word.addEventListener('click', () => edit(card))
    hide.ariaLabel = `${hide.textContent} ${card.term}`
    del.ariaLabel = `Delete ${card.term}`
    hide.addEventListener('click', () =>
      manage('.hide', i, () => save({ ...card, hidden: Number(!card.hidden), action: 'edit' })),
    )
    del.addEventListener('click', () => manage('.delete', i, () => remove(card)))
  })
}
// Saving rebuilds the list, so put keyboard focus back on the same row.
async function manage(button: string, row: number, change: () => unknown) {
  if (busy) {
    return notice('Still saving the last change. Try again in a moment.')
  }
  await change()
  const buttons = document.querySelectorAll<HTMLElement>('.entry ' + button)
  if (document.activeElement === document.body) {
    buttons[Math.min(row, buttons.length - 1)]?.focus()
  }
}
for (const code of Object.keys(languages) as LanguageCode[]) {
  const button = document.createElement('button')
  button.dataset.code = code
  button.innerHTML = languages[code].name + '<small></small>'
  button.addEventListener('click', () => {
    section = localStorage.section = code
    revealed = false
    pinned = undefined
    render()
    refresh()
  })
  $('#languages').append(button)
}
function renderLanguages() {
  for (const button of document.querySelectorAll<HTMLElement>('#languages button')) {
    const code = button.dataset.code as LanguageCode
    const count = due(code).length
    button.classList.toggle('active', code === section)
    button.setAttribute('aria-pressed', String(code === section))
    const badge = $('small', button)
    badge.textContent = String(count || '')
    badge.ariaLabel = count + ' due'
  }
}
function render() {
  const words = inSection()
  renderLanguages()
  $('#study').classList.toggle('active', !library)
  $('#library').classList.toggle('active', library)
  const footer = `<div class="foot">${key ? (offline ? 'Offline · Reconnect to save changes' : 'Private deck · Cloudflare') : 'Practice deck · Saved on this device'}<button id="setup">${key ? 'Settings' : 'Connect'}</button></div>`
  if (library) {
    const query = find<HTMLInputElement>('#search')?.value || ''
    const searching = document.activeElement?.id === 'search'
    main.innerHTML = `<div class="row"><h1>Library</h1><small>${words.length} words</small></div><input id="search" aria-label="Search words" placeholder="Search ${languages[section].name} words"><div id="entries"></div>${footer}`
    $<HTMLInputElement>('#search').value = query
    if (searching) {
      $('#search').focus()
    }
    $('#search').addEventListener('input', list)
    list()
  } else {
    const queue = due(),
      card = (pinned !== undefined ? queue.find((c) => c.id === pinned) : undefined) ?? queue[0],
      today = new Date().setHours(0, 0, 0, 0)
    if (card?.id !== pinned) {
      pinned = undefined
    }
    const active = words.filter((c) => !c.hidden)
    const done = active.filter(
      (c) => (c.memory.last ?? 0) >= today && (c.memory.due ?? 0) > Date.now(),
    ).length
    const total = done + queue.length
    main.innerHTML = `<div class="row"><h1>Today's review</h1><span class="count">${done} of ${total} done</span></div><div class="progress"><div style="width:${total ? (100 * done) / total : 0}%"></div></div><section class="card"></section><div id="controls"></div>${footer}`
    if (card) {
      showCard(card)
    } else {
      const waiting = active.filter((c) => !c.memory.due).length
      const times = active.flatMap((c) => c.memory.due || [])
      if (waiting) {
        times.push(new Date(today).setDate(new Date(today).getDate() + 1))
      }
      const next = times.toSorted((a, b) => a - b)[0]
      const undoBar = history[section].length
        ? `<div class="meta"><span>${languages[section].name}</span><div class="meta-actions"><button id="undo">${icon('undo')}Undo <kbd>Z</kbd></button></div></div>`
        : ''
      $('.card').innerHTML =
        `${undoBar}<div class="content"><h2>${next ? 'All caught up' : words.length ? 'All words are hidden' : 'Add your first word'}</h2><p>${next ? 'Next review · ' + when(next) + (waiting ? `<br>New words waiting · ${waiting}` : '') : words.length ? 'Open a word in the library to bring it back.' : 'Save a word and its meaning to start studying.'}</p><button class="green" id="start">＋ Add word</button></div>`
      find('#undo')?.addEventListener('click', undo)
      $('#start').addEventListener('click', () => edit())
    }
  }
  $('#setup').addEventListener('click', settings)
}
function showCard(card: Card) {
  const reverse = $<HTMLSelectElement>('#direction').value === 'meaning',
    audio = $<HTMLSelectElement>('#audio').value,
    examples = $<HTMLSelectElement>('#examples').value
  const chinese = card.language === 'zh'
  // Sound gives away the pinyin, and an example gives away the word in English-first reviews.
  const audible = revealed || (!reverse && !chinese)
  const example =
    card.example && examples !== 'off' && (revealed || (examples === 'front' && !reverse))
  const word = (style: string) =>
    `<div class="${style}" lang="${card.language}">${escape(card.term)}</div>` +
    (revealed && card.pinyin
      ? `<div class="pinyin" lang="zh-Latn">${escape(card.pinyin)}</div>`
      : '')
  const meaning = (style: string) => `<div class="${style}">${escape(card.meaning)}</div>`
  const origin = chinese ? card.han_viet : card.chu_han
  $('.card').innerHTML =
    `<div class="meta"><span>${languages[card.language].name}</span><div class="meta-actions"><button id="undo" ${history[section].length ? '' : 'disabled'}>${icon('undo')}Undo <kbd>Z</kbd></button><button id="edit" aria-label="Edit word">${icon('edit')}</button></div></div>
    <div class="content">${reverse ? meaning('term') : word('term')}
    ${revealed ? (reverse ? word('answer') : meaning('answer')) : ''}
    ${revealed && origin ? `<div class="origin"><small>${chinese ? 'Hán Việt' : 'Chữ Hán / Nôm'}</small> <span lang="${chinese ? 'vi' : 'zh-Hant'}">${escape(origin)}</span></div>` : ''}
    ${audible && audio !== 'off' ? '<button id="play" aria-label="Play pronunciation" title="Replay audio (R)">' + icon('sound') + '</button>' : ''}
    ${example ? `<div class="example"><span lang="${card.language}">${escape(card.example ?? '')}</span>${revealed && card.example_pinyin ? `<br><small lang="zh-Latn">${escape(card.example_pinyin)}</small>` : ''}</div>` : ''}</div>`
  $('#undo').addEventListener('click', undo)
  $('#edit').addEventListener('click', () => edit(card))
  const play = find('#play')
  if (play) {
    play.addEventListener('click', () => speak(card))
    if (audio === 'auto' && lastSpoken !== card.id) {
      lastSpoken = card.id
      speak(card)
    }
  }
  if (!revealed) {
    $('#controls').innerHTML =
      '<button class="green" id="show">Show answer <kbd>Space</kbd></button>'
    $('#show').addEventListener('click', () => {
      revealed = true
      showCard(card)
    })
    return
  }
  const now = Date.now()
  const choices: [label: string, grade: Grade, digit?: number, hidden?: string][] =
    $<HTMLSelectElement>('#ratings').value === 'two'
      ? [
          ['Fail', 1],
          ['Pass', 3, 2],
          ['Easy', 4, 4, 'hidden'], // Keyboard only.
        ]
      : [
          ['Again', 1],
          ['Hard', 2],
          ['Good', 3],
          ['Easy', 4],
        ]
  $('#controls').innerHTML =
    '<div class="ratings">' +
    choices
      .map(([label, grade, digit = grade, hidden = '']) => {
        const minutes = (schedule({ memory: card.memory, grade, now }).due - now) / 60000
        return `<button data-grade="${grade}" data-key="${digit}" ${hidden}><span>${label} <kbd>${digit}</kbd></span><small>${minutes < 1440 ? minutes + ' min' : minutes / 1440 + ' d'}</small></button>`
      })
      .join('') +
    '</div>'
  for (const button of document.querySelectorAll<HTMLElement>('.ratings button')) {
    button.addEventListener('click', () =>
      save({
        action: 'review',
        id: card.id,
        version: card.version,
        grade: Number(button.dataset.grade),
      }),
    )
  }
}
for (const page of ['study', 'library']) {
  $('#' + page).addEventListener('click', () => {
    library = page === 'library'
    revealed = false
    pinned = undefined
    render()
    refresh()
  })
}
document.addEventListener('keydown', (e) => {
  if (
    library ||
    e.repeat ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    document.querySelector('dialog[open]')
  ) {
    return
  }
  if (e.code === 'Space') {
    const target = find('#show') ?? find('.ratings [data-grade="3"]')
    if (target) {
      e.preventDefault()
      target.click()
    }
    return
  }
  const pressed = e.key.toLowerCase()
  if (pressed === 'z') {
    find('#undo')?.click()
    return
  }
  if (pressed === 'r') {
    find('#play')?.click()
    return
  }
  if (/^[1-4]$/.test(e.key)) {
    find(`.ratings [data-key="${e.key}"]`)?.click()
  }
})
render()
refresh()
window.addEventListener('online', refresh)
window.addEventListener('focus', refresh)
setInterval(() => {
  renderLanguages()
  if (!library && !find('.term') && due().length) {
    render()
  }
  if (!document.hidden && !revealed && !library) {
    refresh()
  }
}, 30000)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js')
}
