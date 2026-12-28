import { clean, languages, limits, required } from './languages.js'
import { schedule } from './schedule.js'
const $ = (s) => document.querySelector(s)
const main = $('main'),
  editor = $('#editor'),
  prefs = $('#prefs'),
  form = $('#word')
const icons = {
  study: 'M3 6h14v15H3z M7 3h14v14',
  library: 'M4 4v16M9 4v16M14 5l5 15',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z',
  edit: 'M4 16L16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
  sound: 'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14',
}
const icon = (name) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`
for (const name of ['study', 'library', 'settings'])
  $('#' + name).insertAdjacentHTML('afterbegin', icon(name))
const escape = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const sample = (language, terms) => terms.map((card) => ({ ...card, language, memory: {} }))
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
let key = localStorage.deckKey,
  cards = key
    ? JSON.parse(localStorage.snapshot || '[]')
    : (JSON.parse(localStorage.practice || 'null') ?? samples)
// Practice decks saved by earlier versions can hold regional codes such as zh-CN.
cards = cards.map((card) => ({ ...card, language: card.language.split('-')[0] }))
let section = Object.hasOwn(languages, localStorage.section) ? localStorage.section : 'vi'
let library = false,
  revealed = false,
  editing,
  busy = false,
  offline = false,
  timer,
  lastSpoken
const options = ['direction', 'examples', 'audio', 'ratings']
for (const name of options) {
  const el = $('#' + name)
  el.value = localStorage[name] || el.value
  el.onchange = () => {
    localStorage[name] = el.value
    revealed = false
    render()
  }
}
function notice(text) {
  const el = $('#notice')
  ;(document.querySelector('dialog[open]') || document.body).append(el)
  el.textContent = text
  el.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => (el.hidden = true), 4500)
}
async function api(data, token = key) {
  const response = await fetch('/api', {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  const result = await response.json()
  if (!response.ok) throw Error(result)
  return result
}
async function refresh() {
  if (!key || busy) return
  const token = key
  try {
    const fresh = await api(null, token)
    if (token !== key || busy) return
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
    notice(e.message)
  }
}
function speak(card) {
  if (!window.speechSynthesis) return notice('This browser cannot play speech.')
  const voice = new SpeechSynthesisUtterance(card.term)
  const { name, voice: locale } = languages[card.language]
  voice.lang = locale
  voice.rate = 0.9
  voice.onerror = (e) => {
    if (!['interrupted', 'canceled'].includes(e.error))
      notice('Check that your device has a ' + name + ' voice.')
  }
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
$('#settings').onclick = settings
$('#connect').onsubmit = async (e) => {
  e.preventDefault()
  const token = $('#connect input').value.trim()
  try {
    const fresh = await api(null, token)
    localStorage.deckKey = token
    localStorage.snapshot = JSON.stringify(fresh)
    location.reload()
  } catch (e) {
    notice(e.message)
  }
}
$('#disconnect').onclick = () => {
  localStorage.removeItem('deckKey')
  localStorage.removeItem('snapshot')
  location.reload()
}
for (const button of document.querySelectorAll('.close'))
  button.onclick = () => button.closest('dialog').close()
function edit(card) {
  editing = card
  const { name, fields } = languages[section]
  $('#word h2').textContent = `${card ? 'Edit' : 'Add'} ${name} word`
  $('#fields').innerHTML = Object.entries(fields)
    .map(([field, label]) => {
      const attributes = `name="${field}" maxlength="${limits[field]}"`
      const input = field.startsWith('example')
        ? `<textarea ${attributes} rows="2"></textarea>`
        : `<input ${attributes} ${required.includes(field) ? 'required' : ''} ${field === 'term' ? 'autofocus' : ''} />`
      return `<label>${label}${input}</label>`
    })
    .join('')
  $('#remove').hidden = !card
  $('#hiding').hidden = !card
  $('#hide').checked = !!card?.hidden
  if (card) for (const field in fields) form.elements[field].value = card[field] ?? ''
  editor.showModal()
}
$('#add').onclick = () => edit()
form.onsubmit = (e) => {
  e.preventDefault()
  let data
  try {
    data = clean({
      ...Object.fromEntries(new FormData(form)),
      language: section,
      hidden: $('#hide').checked,
    })
  } catch (e) {
    return notice(e.message)
  }
  save({ ...data, action: editing ? 'edit' : 'add', id: editing?.id, version: editing?.version })
}
$('#lookup').onclick = (e) => {
  const word = encodeURIComponent(form.elements.term.value.trim())
  e.currentTarget.href = `https://en.wiktionary.org/wiki/${word}#${languages[section].name}`
}
const remove = ({ term, id, version }) =>
  confirm(`Delete ${term} and its review history?`) && save({ action: 'delete', id, version })
$('#remove').onclick = () => remove(editing)
async function save(data) {
  if (busy) return
  busy = true
  try {
    if (key) await api(data)
    const { action, id, grade, ...fields } = data
    let next = cards.slice()
    if (action === 'add' || action === 'edit') {
      if (
        !key &&
        cards.some(
          (c) =>
            c.id !== id &&
            c.term === fields.term &&
            c.meaning === fields.meaning &&
            c.language === fields.language,
        )
      )
        throw Error('Already in the deck.')
      if (action === 'add') next.push({ ...fields, id: crypto.randomUUID(), memory: {} })
      else next = next.map((c) => (c.id === id ? { ...c, ...fields } : c))
    } else if (action === 'delete') next = next.filter((c) => c.id !== id)
    else
      next = next.map((c) =>
        c.id === id ? { ...c, memory: schedule({ memory: c.memory, grade }) } : c,
      )
    if (key) {
      try {
        next = await api()
        offline = false
      } catch {
        offline = true
        notice('Saved. Reconnect to refresh the deck.')
      }
    }
    localStorage[key ? 'snapshot' : 'practice'] = JSON.stringify(next)
    cards = next
    editor.close()
    revealed = false
    render()
    if (action === 'add') notice('Word added.')
  } catch (e) {
    notice(e.message)
  } finally {
    busy = false
  }
}
const inSection = (code = section) => cards.filter((c) => c.language === code)
const due = (code) =>
  inSection(code)
    .filter((c) => !c.hidden && (!c.memory.due || c.memory.due <= Date.now()))
    .sort((a, b) => (a.memory.due ?? Infinity) - (b.memory.due ?? Infinity))
const when = (time) =>
  new Date(time).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
function list() {
  const query = $('#search').value.toLowerCase()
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
    const [word, hide, del] = el.children
    word.onclick = () => edit(card)
    hide.ariaLabel = `${hide.textContent} ${card.term}`
    del.ariaLabel = `Delete ${card.term}`
    hide.onclick = () =>
      manage('.hide', i, () => save({ ...card, hidden: Number(!card.hidden), action: 'edit' }))
    del.onclick = () => manage('.delete', i, () => remove(card))
  })
}
// Saving rebuilds the list, so put keyboard focus back on the same row.
async function manage(button, row, change) {
  if (busy) return notice('Still saving the last change. Try again in a moment.')
  await change()
  const buttons = document.querySelectorAll('.entry ' + button)
  if (document.activeElement === document.body) buttons[Math.min(row, buttons.length - 1)]?.focus()
}
for (const [code, { name }] of Object.entries(languages)) {
  const button = document.createElement('button')
  button.dataset.code = code
  button.innerHTML = name + '<small></small>'
  button.onclick = () => {
    section = localStorage.section = code
    revealed = false
    render()
    refresh()
  }
  $('#languages').append(button)
}
function renderLanguages() {
  for (const button of $('#languages').children) {
    const { code } = button.dataset
    const count = due(code).length
    button.classList.toggle('active', code === section)
    button.setAttribute('aria-pressed', code === section)
    button.lastChild.textContent = count || ''
    button.lastChild.ariaLabel = count + ' due'
  }
}
function render() {
  const words = inSection()
  renderLanguages()
  $('#study').classList.toggle('active', !library)
  $('#library').classList.toggle('active', library)
  const footer = `<div class="foot">${key ? (offline ? 'Offline · Reconnect to save changes' : 'Private deck · Cloudflare') : 'Practice deck · Saved on this device'}<button id="setup">${key ? 'Settings' : 'Connect'}</button></div>`
  if (library) {
    const query = $('#search')?.value || ''
    const searching = document.activeElement?.id === 'search'
    main.innerHTML = `<div class="row"><h1>Library</h1><small>${words.length} words</small></div><input id="search" aria-label="Search words" placeholder="Search ${languages[section].name} words"><div id="entries"></div>${footer}`
    $('#search').value = query
    if (searching) $('#search').focus()
    $('#search').oninput = list
    list()
  } else {
    const queue = due(),
      card = queue[0],
      today = new Date().setHours(0, 0, 0, 0)
    const active = words.filter((c) => !c.hidden)
    const done = active.filter((c) => c.memory.last >= today && c.memory.due > Date.now()).length
    const total = done + queue.length
    main.innerHTML = `<div class="row"><h1>Today's review</h1><span class="count">${done} of ${total} done</span></div><div class="progress"><div style="width:${total ? (100 * done) / total : 0}%"></div></div><section class="card"></section><div id="controls"></div>${footer}`
    if (card) showCard(card)
    else {
      const next = active.map((c) => c.memory.due).sort((a, b) => a - b)[0]
      $('.card').innerHTML =
        `<div class="content"><h2>${next ? 'All caught up' : words.length ? 'All words are hidden' : 'Add your first word'}</h2><p>${next ? 'Next review · ' + when(next) : words.length ? 'Open a word in the library to bring it back.' : 'Save a word and its meaning to start studying.'}</p><button class="green" id="start">＋ Add word</button></div>`
      $('#start').onclick = () => edit()
    }
  }
  $('#setup').onclick = settings
}
function showCard(card) {
  const reverse = $('#direction').value === 'meaning',
    audio = $('#audio').value,
    examples = $('#examples').value
  const chinese = card.language === 'zh'
  // Sound gives away the pinyin, and an example gives away the word in English-first reviews.
  const audible = revealed || (!reverse && !chinese)
  const example =
    card.example && examples !== 'off' && (revealed || (examples === 'front' && !reverse))
  const word = (style) =>
    `<div class="${style}" lang="${card.language}">${escape(card.term)}</div>` +
    (revealed && card.pinyin
      ? `<div class="pinyin" lang="zh-Latn">${escape(card.pinyin)}</div>`
      : '')
  const meaning = (style) => `<div class="${style}">${escape(card.meaning)}</div>`
  const origin = chinese ? card.han_viet : card.chu_han
  $('.card').innerHTML =
    `<div class="meta">${languages[card.language].name}<button id="edit" aria-label="Edit word">${icon('edit')}</button></div>
    <div class="content">${reverse ? meaning('term') : word('term')}
    ${revealed ? (reverse ? word('answer') : meaning('answer')) : ''}
    ${revealed && origin ? `<div class="origin"><small>${chinese ? 'Hán Việt' : 'Chữ Hán / Nôm'}</small> <span lang="${chinese ? 'vi' : 'zh-Hant'}">${escape(origin)}</span></div>` : ''}
    ${audible && audio !== 'off' ? '<button id="play" aria-label="Play pronunciation">' + icon('sound') + '</button>' : ''}
    ${example ? `<div class="example"><span lang="${card.language}">${escape(card.example)}</span>${revealed && card.example_pinyin ? `<br><small lang="zh-Latn">${escape(card.example_pinyin)}</small>` : ''}</div>` : ''}</div>`
  $('#edit').onclick = () => edit(card)
  if ($('#play')) {
    $('#play').onclick = () => speak(card)
    if (audio === 'auto' && lastSpoken !== card.id) {
      lastSpoken = card.id
      speak(card)
    }
  }
  if (!revealed) {
    $('#controls').innerHTML =
      '<button class="green" id="show">Show answer <kbd>Space</kbd></button>'
    $('#show').onclick = () => {
      revealed = true
      showCard(card)
    }
    return
  }
  const now = Date.now()
  const choices =
    $('#ratings').value === 'two'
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
      .map(([label, grade, key = grade, hidden = '']) => {
        const minutes = (schedule({ memory: card.memory, grade, now }).due - now) / 60000
        return `<button data-grade="${grade}" data-key="${key}" ${hidden}><span>${label} <kbd>${key}</kbd></span><small>${minutes < 1440 ? minutes + ' min' : minutes / 1440 + ' d'}</small></button>`
      })
      .join('') +
    '</div>'
  document
    .querySelectorAll('.ratings button')
    .forEach(
      (el, i) =>
        (el.onclick = () =>
          save({ action: 'review', id: card.id, version: card.version, grade: choices[i][1] })),
    )
}
for (const page of ['study', 'library'])
  $('#' + page).onclick = () => {
    library = page === 'library'
    revealed = false
    render()
    refresh()
  }
document.addEventListener('keydown', (e) => {
  if (
    library ||
    e.repeat ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    document.querySelector('dialog[open]')
  )
    return
  if (e.code === 'Space' && $('#show')) {
    e.preventDefault()
    $('#show').click()
  }
  if (/^[1-4]$/.test(e.key)) $(`.ratings [data-key="${e.key}"]`)?.click()
})
render()
refresh()
window.addEventListener('online', refresh)
window.addEventListener('focus', refresh)
setInterval(() => {
  renderLanguages()
  if (!library && !$('.term') && due().length) render()
  if (!document.hidden && !revealed && !library) refresh()
}, 30000)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
