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
const names = new Intl.DisplayNames(['en'], { type: 'language' })
const languageName = (code) => {
  try {
    return names.of(code)
  } catch {
    return code
  }
}
const languages =
  'vi en es fr de id it ja ko zh-CN zh-TW pt-BR ru ar th nl hi tr pl sv da no fi el he uk ms fil km lo my ta bn fa hu cs ro sw yue'.split(
    ' ',
  )
for (const code of languages) form.elements.language.add(new Option(languageName(code), code))
const samples = [
  ['bình minh', 'sunrise', 'Chúng tôi thức dậy lúc bình minh.', 'We woke up at sunrise.'],
  ['dòng sông', 'river', 'Dòng sông chảy qua thành phố.', 'The river flows through the city.'],
  ['cà phê', 'coffee', 'Bạn uống cà phê không?', 'Do you drink coffee?'],
  ['chiếc lá', 'leaf', 'Một chiếc lá rơi xuống nước.', 'A leaf fell into the water.'],
  ['cơn mưa', 'rain shower', 'Cơn mưa đã tạnh.', 'The rain has stopped.'],
  ['hẹn gặp lại', 'see you again', 'Hẹn gặp lại ngày mai!', 'See you tomorrow!'],
].map(([term, meaning, example, translation], id) => ({
  id,
  term,
  meaning,
  example,
  translation,
  language: 'vi',
  memory: {},
}))
let key = localStorage.deckKey,
  cards = key
    ? JSON.parse(localStorage.snapshot || '[]')
    : (JSON.parse(localStorage.practice || 'null') ?? samples)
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
  voice.lang = card.language
  voice.rate = 0.9
  voice.onerror = (e) => {
    if (!['interrupted', 'canceled'].includes(e.error))
      notice('Check that your device has a ' + languageName(card.language) + ' voice.')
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
  form.reset()
  $('#word h2').textContent = card ? 'Edit word' : 'Add word'
  $('#remove').hidden = !card
  const lang = card?.language || localStorage.lang || 'vi'
  if (![...form.elements.language.options].some((o) => o.value === lang))
    form.elements.language.add(new Option(languageName(lang), lang))
  form.elements.language.value = lang
  if (card) for (const field of new FormData(form).keys()) form.elements[field].value = card[field]
  editor.showModal()
}
$('#add').onclick = () => edit()
form.onsubmit = (e) => {
  e.preventDefault()
  const data = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]))
  if (!data.term || !data.meaning) return notice('Enter a word and meaning.')
  localStorage.lang = data.language
  save({ ...data, action: editing ? 'edit' : 'add', id: editing?.id, version: editing?.version })
}
$('#remove').onclick = () => {
  if (confirm('Delete this word and its review history?'))
    save({ action: 'delete', id: editing.id, version: editing.version })
}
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
const due = () =>
  cards
    .filter((c) => !c.memory.due || c.memory.due <= Date.now())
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
  const matches = cards.filter((c) => (c.term + ' ' + c.meaning).toLowerCase().includes(query))
  $('#entries').innerHTML =
    matches
      .map(
        (c) =>
          `<button class="entry"><span>${escape(c.term)}<small>${escape(c.meaning)}</small></span><small>${!c.memory.due ? 'New' : c.memory.due <= Date.now() ? 'Due' : when(c.memory.due)}</small></button>`,
      )
      .join('') || '<p>No words found.</p>'
  document.querySelectorAll('.entry').forEach((el, i) => (el.onclick = () => edit(matches[i])))
}
function render() {
  $('#study').classList.toggle('active', !library)
  $('#library').classList.toggle('active', library)
  const footer = `<div class="foot">${key ? (offline ? 'Offline · Reconnect to save changes' : 'Private deck · Cloudflare') : 'Practice deck · Saved on this device'}<button id="setup">${key ? 'Settings' : 'Connect'}</button></div>`
  if (library) {
    const query = $('#search')?.value || ''
    main.innerHTML = `<div class="row"><h1>Library</h1><small>${cards.length} words</small></div><input id="search" aria-label="Search words" placeholder="Search words and meanings"><div id="entries"></div>${footer}`
    $('#search').value = query
    $('#search').oninput = list
    list()
  } else {
    const queue = due(),
      card = queue[0],
      today = new Date().setHours(0, 0, 0, 0)
    const done = cards.filter((c) => c.memory.last >= today && c.memory.due > Date.now()).length
    const total = done + queue.length
    main.innerHTML = `<div class="row"><h1>Today's review</h1><span class="count">${done} of ${total} done</span></div><div class="progress"><div style="width:${total ? (100 * done) / total : 0}%"></div></div><section class="card"></section><div id="controls"></div>${footer}`
    if (card) showCard(card)
    else {
      const next = cards.map((c) => c.memory.due).sort((a, b) => a - b)[0]
      $('.card').innerHTML =
        `<div class="content"><h2>${next ? 'All caught up' : 'Add your first word'}</h2><p>${next ? 'Next review · ' + when(next) : 'Save a word and its meaning to start studying.'}</p><button class="green" id="start">＋ Add word</button></div>`
      $('#start').onclick = () => edit()
    }
  }
  $('#setup').onclick = settings
}
function showCard(card) {
  const reverse = $('#direction').value === 'meaning',
    audio = $('#audio').value,
    examples = $('#examples').value
  const visible = !reverse || revealed
  const example = examples !== 'off' && (revealed || examples === 'front')
  $('.card').innerHTML =
    `<div class="meta">${escape(languageName(card.language))}<button id="edit" aria-label="Edit word">${icon('edit')}</button></div>
    <div class="content"><div class="term" dir="auto">${escape(reverse ? card.meaning : card.term)}</div>
    ${revealed ? '<div class="answer" dir="auto">' + escape(reverse ? card.term : card.meaning) + '</div>' : ''}
    ${visible && audio !== 'off' ? '<button id="play" aria-label="Play pronunciation">' + icon('sound') + '</button>' : ''}
    ${example ? '<div class="example" dir="auto">' + escape(card.example) + (revealed ? '<br><small>' + escape(card.translation) + '</small>' : '') + '</div>' : ''}</div>`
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
          ['Pass', 3],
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
      .map(([label, grade]) => {
        const minutes = (schedule({ memory: card.memory, grade, now }).due - now) / 60000
        return `<button data-grade="${grade}">${label}<small>${minutes < 1440 ? minutes + ' min' : minutes / 1440 + ' d'}</small></button>`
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
  if (/^[1-4]$/.test(e.key))
    document.querySelectorAll('.ratings button')[Number(e.key) - 1]?.click()
})
render()
refresh()
window.addEventListener('online', refresh)
window.addEventListener('focus', refresh)
setInterval(() => {
  if (!library && !$('.term') && due().length) render()
  if (!document.hidden && !revealed && !library) refresh()
}, 30000)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
