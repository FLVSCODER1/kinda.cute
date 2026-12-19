import { blankProfile, mountEditor, connections } from './editor.mjs'
import { icon, portrait } from './art.mjs'
import { profiles, mutual, remaining, decide, fresh } from './deck.mjs'

const get = (selector) => document.querySelector(selector)
const app = get('#app')
const dialog = get('dialog')
const label = (name) => name[0].toUpperCase() + name.slice(1)
const ids = profiles.map((_, i) => i)
let person = blankProfile()
let state = fresh()
let page = 'discover'
let opening = false
let toastTimer
let start
const button = (action, text, cls = 'btn', attrs = '') =>
  '<button data-action="' + action + '" class="' + cls + '" ' + attrs + '>' + text + '</button>'

function toast(message) {
  get('#notice').textContent = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    get('#notice').textContent = ''
  }, 2200)
}

function modes() {
  return (
    '<div class="mode" role="group" aria-label="View">' +
    ['pack', 'swipe', 'grid']
      .map((mode) =>
        button(
          mode,
          icon(mode) + label(mode),
          state.mode === mode ? 'selected' : '',
          'aria-pressed="' + (state.mode === mode) + '"',
        ),
      )
      .join('') +
    '</div>'
  )
}

function home() {
  const date = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' }).format(
    new Date(),
  )
  return (
    '<section class="hero"><div class="intro"><div class="eyebrow">' +
    icon('discover') +
    date +
    '</div><h1>The Daily <br>Seven<em>.</em></h1><p>7 cards. 4 likes. Maybe something.</p></div>' +
    get('#wrapper').innerHTML +
    '<div class="cta">' +
    button('open', 'Open pack ' + icon('arrow'), 'btn primary') +
    modes() +
    '</div></section>'
  )
}

function card(i, hidden = false) {
  const [name, , , , color, shape] = profiles[i]
  const selection = state.choices[i]
  const caption = selection ? (selection === 'like' ? '♥ Liked' : 'Passed') : 'View profile'
  return button(
    (hidden ? 'flip' : 'profile') + '-' + i,
    hidden
      ? '<small>0' + (i + 1) + '</small>' + get('.word').innerHTML
      : portrait(shape) +
          '<b>' +
          name +
          '</b><span>' +
          (page === 'matches' ? 'View match' : caption) +
          '</span>',
    'card' + (hidden ? ' back' : ''),
    'style="--tint:' +
      color +
      '" aria-label="' +
      (hidden ? 'Reveal card ' + (i + 1) : name + ' · ' + caption) +
      '"',
  )
}

function updateSharedInterests() {
  for (const item of document.querySelectorAll('.profile .overlap')) {
    const id = Number(item.closest('.profile').dataset.id)
    const shared = connections(person.tags, id, profiles[id].slice(1, 3))
    item.hidden = !shared.length
    item.textContent = shared.length ? 'Shared interests · ' + shared.join(' · ') : ''
  }
}

function profile(i) {
  const [name, a, b, prompt, color, shape] = profiles[i]
  const action = state.choices[i]
  const buttons =
    button('pass-' + i, icon('close') + ' Pass') +
    button(
      'like-' + i,
      icon('heart') + (remaining(state) ? ' Like' : ' No likes left'),
      'btn primary',
      remaining(state) ? '' : 'disabled',
    )
  return (
    '<article class="profile" data-id="' +
    i +
    '"><div class="pic" style="--tint:' +
    color +
    '">' +
    portrait(shape) +
    '</div>' +
    '<h2 id="profileName">' +
    name +
    '</h2><div class="inline">' +
    [a, b].map((t) => '<span class="pill">' + t + '</span>').join('') +
    '</div>' +
    '<p>' +
    prompt +
    '</p>' +
    '<strong class="overlap" hidden></strong>' +
    '<div class="actions">' +
    (action
      ? action === 'like'
        ? mutual.has(i)
          ? 'Sample match · Chat is off'
          : 'Liked'
        : 'Passed'
      : buttons) +
    '</div></article>'
  )
}

function discover() {
  if (!state.opened && state.mode === 'pack') return home()
  const pending = ids.filter((i) => !state.choices[i])
  const hidden = (i) => state.mode === 'pack' && !state.seen.includes(i)
  const tools =
    '<div class="tools"><h1>Daily Seven<em>.</em></h1>' +
    modes() +
    (ids.some(hidden) ? button('all', 'Reveal all', 'btn primary') : '') +
    '</div>'
  if (state.mode === 'swipe')
    return (
      tools +
      (pending.length
        ? '<div class="column"><p class="note">Swipe left to pass or right to like · ' +
          pending.length +
          ' left</p>' +
          profile(pending[0]) +
          '</div>'
        : '<section class="panel"><h2>That’s all seven.</h2>' + button('grid', 'Review cards') + '</section>')
    )
  return (
    tools +
    '<p class="note">' +
    (ids.some(hidden) ? 'Tap a card to turn it over.' : 'Select a card to see the profile.') +
    '</p>' +
    '<div class="cards">' +
    ids.map((i) => card(i, hidden(i))).join('') +
    '</div>'
  )
}

function matches() {
  const matched = ids.filter((i) => state.choices[i] === 'like' && mutual.has(i))
  if (!matched.length)
    return (
      '<section class="panel">' +
      portrait('flower') +
      '<h1>Matches</h1><p>When a sample profile likes you back, you’ll see it here. Open the Daily Seven to try it out.</p>' +
      button('grid', 'Browse cards', 'btn primary') +
      '</section>'
    )
  return (
    '<div class="panel"><h1>Matches</h1><p>These are simulated matches. Messaging is off.</p><div class="actions">' +
    matched.map((i) => button('profile-' + i, portrait(profiles[i][5]) + profiles[i][0], 'match')) +
    '</div></div>'
  )
}

function draw() {
  get('nav').innerHTML = ['discover', 'matches', 'me']
    .map((key) =>
      button(
        key,
        icon(key) + label(key),
        'tab' + (key === page ? ' selected' : ''),
        key === page ? 'aria-current="page"' : '',
      ),
    )
    .join('')
  get('#likes').innerHTML = icon('heart') + remaining(state) + ' left'
  get('#likes').setAttribute('aria-label', remaining(state) + ' likes left')
  get('#theme').innerHTML = icon(document.documentElement.classList.contains('dark') ? 'sun' : 'moon')
  if (page === 'me') mountEditor(app, person)
  else {
    person.refreshTags = updateSharedInterests
    person.refreshPhotos = person.photoError = undefined
    app.innerHTML = page === 'discover' ? discover() : matches()
    updateSharedInterests()
  }
}

function modal(content, title = 'modalTitle') {
  dialog.innerHTML = button('close', icon('close'), 'circle', 'aria-label="Close"') + content
  dialog.setAttribute('aria-labelledby', title)
  updateSharedInterests()
  dialog.showModal()
}

function run(action) {
  if (opening) return
  const before = page
  const [key, raw] = action.split('-')
  const i = Number(raw)
  const focus = document.activeElement?.dataset.action
  if (dialog.open) dialog.close()
  dialog.replaceChildren()
  if (key === 'close') return
  if (key === 'info')
    return modal(
      '<h2 id="modalTitle">Try kinda.</h2><p>Open seven fictional cards and spend up to four likes. Try different views or pick interests in Me. Only interest labels go to our server to check for similar hobbies. Your name, bio and pictures stay in this tab. No accounts or messaging. Refresh or reset to start over.</p>' +
        button('close', 'Got it', 'btn primary'),
    )
  if (key === 'reset')
    return modal(
      '<h2 id="modalTitle">Reset your demo?</h2><p>This clears your profile and photos and restores all seven cards and four likes.</p><div class="actions">' +
        button('close', 'Cancel') +
        button('confirm', 'Reset', 'btn primary') +
        '</div>',
    )
  if (key === 'profile') return modal(profile(i), 'profileName')
  if (key === 'open') {
    opening = true
    get('.scene').classList.add('opening')
    setTimeout(
      () => {
        opening = false
        state.opened = true
        draw()
        get('.cards').classList.add('dealt')
        get('[data-action="flip-0"]')?.focus({ preventScroll: true })
      },
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 380,
    )
    return
  }
  if (key === 'theme') {
    document.documentElement.classList.toggle('dark')
    get('#theme').innerHTML = icon(document.documentElement.classList.contains('dark') ? 'sun' : 'moon')
    return
  }
  if (key === 'confirm') {
    state = fresh()
    person = blankProfile()
    page = 'discover'
  }
  if (['discover', 'matches', 'me'].includes(key)) page = key
  if (['pack', 'swipe', 'grid'].includes(key)) {
    state.mode = key
    page = 'discover'
    if (key !== 'pack') state.opened = true
  }
  if (key === 'flip') state.seen.push(i)
  if (key === 'all') state.seen = [...ids]
  if (key === 'like' || key === 'pass') {
    if (!decide(state, i, key)) return toast('All four likes used')
    if (!state.seen.includes(i)) state.seen.push(i)
    if (key === 'like' && mutual.has(i)) {
      draw()
      return modal(
        portrait(profiles[i][5]) +
          '<h2 id="modalTitle">It’s mutual!</h2><p>You and ' +
          profiles[i][0] +
          ' are a sample match. No messages are sent.</p><div class="actions">' +
          button('close', 'Keep browsing') +
          button('matches', 'See matches', 'btn primary') +
          '</div>',
      )
    }
    toast(key === 'like' ? 'Liked ' + profiles[i][0] : 'Passed')
  }
  draw()
  if (before !== page) window.scrollTo(0, 0)
  if (document.activeElement === document.body && focus) {
    get('[data-action="' + (key === 'flip' ? 'profile-' + i : focus) + '"]')?.focus({ preventScroll: true })
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]')
  if (button) run(button.dataset.action)
})
dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
    dialog.close()
})
app.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return
  const target = event.target.closest('.packet, .profile')
  if (!target || event.target.closest('.profile button')) return
  start = { target, x: event.clientX, y: event.clientY }
  target.setPointerCapture(event.pointerId)
})
app.addEventListener('pointercancel', () => {
  start = null
})
app.addEventListener('pointerup', (event) => {
  if (!start) return
  const { target, x, y } = start
  start = null
  const dx = event.clientX - x
  if (Math.abs(dx) < 54 || Math.abs(dx) < Math.abs(event.clientY - y) * 1.3) return
  if (target.classList.contains('packet')) run('open')
  else run((dx > 0 ? 'like-' : 'pass-') + target.dataset.id)
})
if (matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark')
draw()
