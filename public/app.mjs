import { hasContact } from './safety.mjs'
import { loadDisplay, saveDisplay, clearDisplay } from './preferences.mjs'
import { sampleCards } from './samples.mjs'
import { bindWrapper, tear, deal, flip } from './pack.mjs'
import { blankProfile, mountEditor, connections, clearProfile, clearPhotos } from './editor.mjs'
import { icon, portrait } from './art.mjs'
import { fit, sample } from './customize.mjs'
import {
  roster as profiles,
  mutual,
  remaining,
  startDemo,
  choose,
  undo,
  settle,
  finish,
  next,
  advance,
  releaseDay,
  season,
} from './deck.mjs'

const get = (selector) => document.querySelector(selector)
const app = get('#app')
const dialog = get('dialog')
const label = (name) => name[0].toUpperCase() + name.slice(1)
let demo = startDemo(),
  ids = demo.ids,
  shift = 0
const person = blankProfile()
let state = demo.pack
let page = 'discover'
let opening = false
let toastTimer
let start
let installPrompt
const button = (action, text, cls = 'btn', attrs = '') =>
  '<button data-action="' + action + '" class="' + cls + '" ' + attrs + '>' + text + '</button>'

function toast(message) {
  get('#notice').textContent = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    get('#notice').textContent = ''
  }, 2200)
}

let mode, reduce
function applyDisplay(display) {
  mode = display?.mode ?? 'pack'
  reduce = display?.reduce ?? false
  document.documentElement.classList.toggle(
    'dark',
    display?.dark ?? matchMedia('(prefers-color-scheme: dark)').matches,
  )
  document.documentElement.classList.toggle('quiet', reduce)
}
const motion = () => !reduce && !matchMedia('(prefers-reduced-motion: reduce)').matches && !!app.animate

function settings() {
  const descriptions = {
    pack: 'Tear the wrapper and flip each card.',
    swipe: 'Review one card at a time.',
    grid: 'See the whole set at once.',
  }
  const choices = Object.entries(descriptions)
    .map(
      ([key, description]) =>
        '<label class="choice">' +
        icon(key) +
        '<span><b>' +
        label(key) +
        '</b><small>' +
        description +
        '</small></span>' +
        '<input type="radio" name="mode" value="' +
        key +
        '" ' +
        (mode === key ? 'checked' : '') +
        '></label>',
    )
    .join('')
  modal(
    '<section class="settings"><h2 id="modalTitle">Settings</h2>' +
      '<fieldset><legend>Discovery mode</legend>' +
      choices +
      '</fieldset>' +
      '<label class="switch">Dark theme<input type="checkbox" id="dark" ' +
      (document.documentElement.classList.contains('dark') ? 'checked' : '') +
      '></label>' +
      '<label class="switch">Reduce motion<input type="checkbox" id="reduce" ' +
      (reduce ? 'checked' : '') +
      '></label>' +
      '<small>Done saves these settings in this browser. Your device’s reduced motion preference always takes priority.</small>' +
      button('save', 'Done', 'btn primary') +
      '</section>',
  )
}

async function openPack(direction = 1, progress = 0) {
  const packet = get('.packet')
  if (!packet || opening) return
  opening = true
  const original = demo
  const origin = packet.getBoundingClientRect()
  const animate = motion()
  try {
    if (animate) await tear(packet, direction, progress)
  } finally {
    opening = false
    if (demo === original) {
      state.opened = true
      draw()
      if (animate) deal([...app.querySelectorAll('.card')], origin)
      get('.back')?.focus({ preventScroll: true })
    }
  }
}

function rank(i) {
  const topics = profiles[i].slice(1, 3)
  const result = fit(person, i)
  if (!result) return -Infinity
  const learned = topics.reduce((sum, t) => sum + (demo.weights.get(t) || 0), 0)
  return connections(person.tags, i, topics).length * 3 + result.points + Math.max(-2, Math.min(2, learned))
}
function syncPack() {
  state = demo.pack
  state.mode = mode
  ids = demo.ids
  document.body.dataset.season = season(demo.packDay)
}
function home() {
  const edition = season(demo.packDay)

  const date = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(demo.packDay * 86400000 + 43200000))
  return (
    '<section class="hero"><div class="intro"><div class="eyebrow">' +
    icon('discover') +
    (demo.day > demo.packDay ? '1 more pack waiting · ' : '') +
    date +
    (edition ? ' · ' + edition + ' edition' : '') +
    '</div><h1>Your Daily Seven<em>.</em></h1><p>' +
    ids.length +
    ' profiles · ' +
    remaining(state) +
    ' likes</p></div>' +
    get('#wrapper').innerHTML +
    '<div class="cta">' +
    button('open', 'Open today’s pack ' + icon('arrow'), 'btn primary') +
    '<small class="hint">Tap to open</small></div></section>'
  )
}

function cover(name, shape) {
  const photo = sampleCards.get(name)?.cover
  return photo ? '<span class="stock">' + photo + '<small>Stock photo</small></span>' : portrait(shape)
}

function card(i, hidden = false) {
  const [name, , , , color, shape] = profiles[i]
  const selection = state.choices[i]
  const caption = selection ? (selection === 'like' ? '♥ Liked' : 'Passed') : 'View profile'
  return button(
    (hidden ? 'flip' : 'profile') + '-' + i,
    hidden
      ? '<small>0' + (ids.indexOf(i) + 1) + '</small>' + get('.word').innerHTML
      : cover(name, shape) +
          '<b>' +
          name +
          '</b><span>' +
          (page === 'matches' ? 'View match' : caption) +
          '</span>',
    'card' + (hidden ? ' back' : ''),
    'style="--tint:' +
      color +
      '" aria-label="' +
      (hidden ? 'Reveal card ' + (ids.indexOf(i) + 1) : name + ' · ' + caption) +
      '"',
  )
}

function updateSharedInterests() {
  for (const item of document.querySelectorAll('.profile .overlap')) {
    const id = Number(item.closest('.profile').dataset.id)
    const shared = connections(person.tags, id, profiles[id].slice(1, 3))
    shared.push(...(fit(person, id)?.facts || []))
    item.hidden = !shared.length
    item.textContent = shared.length ? 'In common · ' + shared.join(' · ') : ''
  }
}

function profile(i) {
  const [name, a, b, prompt, color, shape] = profiles[i]
  if (!state.viewed.includes(i) && ids.includes(i)) state.viewed.push(i)
  const action = demo.likes.has(i) ? 'like' : state.choices[i]
  const mock = sampleCards.get(name)
  const goal = sample(i).goal
  const reaction = demo.likes.get(i)
  const detail = mutual.has(i) && reaction?.target ? '<p class="reply"></p>' : ''
  const extras = action
    ? ''
    : `<details class="reaction"><summary>Like something specific</summary>
  <label>Like <select aria-label="Like target">${['Profile', 'Photo', 'Bio', 'Prompt', a, b].map((t) => '<option>' + t + '</option>').join('')}</select></label>
  <textarea maxlength="120" aria-label="Optional comment" placeholder="Optional comment · demo only"></textarea>
  <small>Visible here after a sample match. Nothing is sent.</small></details>`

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
    cover(name, shape) +
    '</div><h2 id="profileName">' +
    name +
    (mock
      ? '</h2><small>Fictional profile · Stock photos</small>'
      : ', ' +
        sample(i).age +
        '</h2><details class="verify"><summary>✓ Demo badge</summary>Sample checks only · enrollment, age and photo. No real person was verified.</details>') +
    '<div class="inline">' +
    [a, b].map((t) => '<span class="pill">' + t + '</span>').join('') +
    '</div>' +
    '<small>' +
    goal +
    '</small>' +
    (mock
      ? '<section class="story">' + mock.story + '</section>'
      : '<p>Usually up for ' +
        a.toLowerCase() +
        ' and ' +
        b.toLowerCase() +
        '.</p><small>One thing about me…</small><p>' +
        prompt +
        '</p>') +
    '<strong class="overlap" hidden></strong>' +
    detail +
    extras +
    '<div class="actions">' +
    (action
      ? action === 'like'
        ? demo.pending.has(i)
          ? 'Like pending'
          : mutual.has(i)
            ? 'Sample match · Chat is off'
            : 'Liked'
        : 'Passed'
      : buttons) +
    '</div>' +
    (!action ? button('hide-' + i, 'Don’t show again', 'dismiss') : '') +
    '</article>'
  )
}

function discover() {
  if (demo.done || !ids.length)
    return (
      '<section class="panel"><h1>All caught up.</h1><p>New packs arrive at 4:30 PM Central. Only eligible cards can return.</p>' +
      button('tomorrow', 'Try next day', 'btn primary') +
      '</section>'
    )
  if (!state.opened && state.mode === 'pack') return home()
  const pending = ids.filter((i) => !state.choices[i])
  const hidden = (i) => state.mode === 'pack' && !state.seen.includes(i)
  const tools =
    '<div class="tools"><h1>Daily Seven<em>.</em></h1>' +
    (ids.some(hidden) ? button('all', 'Reveal all', 'btn primary') : '') +
    '</div>'
  const bar =
    '<div class="packbar"><span>' +
    (demo.day > demo.packDay ? 'Oldest first · 1 more pack waiting' : 'Next drop · 4:30 PM CT') +
    '</span>' +
    button('finish', 'Finish pack', 'dismiss', demo.pending.size ? 'disabled' : '') +
    '</div>'
  if (state.mode === 'swipe')
    return (
      tools +
      bar +
      (pending.length
        ? '<div class="column"><p class="note">Swipe left to pass or right to like · ' +
          pending.length +
          ' left</p>' +
          profile(pending[0]) +
          '</div>'
        : '<section class="panel"><h2>That’s the whole pack.</h2>' +
          button('settings', 'Change discovery mode') +
          '</section>')
    )
  return (
    tools +
    bar +
    '<p class="note">' +
    (ids.some(hidden) ? 'Tap a card to turn it over.' : 'Select a card to see the profile.') +
    '</p>' +
    '<div class="cards">' +
    ids.map((i) => card(i, hidden(i))).join('') +
    '</div>'
  )
}

function matches() {
  const matched = [...demo.likes.keys()].filter((i) => mutual.has(i))
  if (!matched.length)
    return (
      '<section class="panel">' +
      portrait('flower') +
      '<h1>Matches</h1><p>When a sample profile likes you back, you’ll see it here. Open the Daily Seven to try it out.</p>' +
      button('discover', 'Browse cards', 'btn primary') +
      '</section>'
    )
  return (
    '<div class="panel"><h1>Matches</h1><p>These are simulated matches. Messaging is off.</p><div class="actions">' +
    matched.map((i) =>
      button('profile-' + i, cover(profiles[i][0], profiles[i][5]) + profiles[i][0], 'match'),
    ) +
    '</div></div>'
  )
}

function renderLikes() {
  const count = demo.done ? 0 : remaining(state)
  get('#likes').innerHTML = icon('heart') + count + ' left'
  get('#likes').setAttribute('aria-label', count + ' likes left')
}

function draw() {
  syncPack()
  renderUndo()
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
  renderLikes()
  get('#settings').innerHTML = icon('settings')
  if (page === 'me') mountEditor(app, person)
  else {
    person.refreshTags = updateSharedInterests
    person.refreshPhotos = person.photoError = undefined
    app.innerHTML = page === 'discover' ? discover() : matches()
    const packet = get('.packet')
    if (packet) {
      packet.querySelector('.count').textContent = ids.length + (ids.length === 1 ? ' CARD' : ' CARDS')
      bindWrapper(packet, openPack, motion)
    }
    updateSharedInterests()
  }
}

function modal(content, title = 'modalTitle') {
  dialog.innerHTML =
    button('close', icon('close'), 'circle', 'aria-label="Close" autofocus') +
    '<div class="dialog-body" tabindex="0" role="region" aria-labelledby="' +
    title +
    '">' +
    content +
    '</div>'
  dialog.setAttribute('aria-labelledby', title)
  updateSharedInterests()
  const article = dialog.querySelector('article')
  if (article) {
    const id = Number(article.dataset.id)
    const note = demo.likes.get(id)?.comment
    if (article.querySelector('.reply'))
      article.querySelector('.reply').textContent =
        'You liked ' + demo.likes.get(id).target + (note ? ' · ' + note : '')
    if (demo.pending.has(id)) article.append(undoButton(id))
  }
  dialog.showModal()
  dialog.querySelector('.dialog-body').scrollTop = 0
}

const erasures = {
  photos: [
    'Remove photos',
    'Remove every photo, including the cover and copies in the review simulator. Keep the rest of your profile.',
  ],
  profile: [
    'Clear profile',
    'Remove photos, bio, interests, answers and private preferences. Keep card activity and display settings.',
  ],
  activity: [
    'Clear activity',
    'Clear likes, comments, passes, dismissals and sample matches. This restarts the pack. Keep your profile and display settings.',
  ],
}

function privacy() {
  const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's')
  modal(
    '<section class="settings"><h2 id="modalTitle">My data</h2>' +
      '<p>This tab holds your profile and demo activity. Refreshing or leaving clears both. Only display settings are saved in this browser.</p>' +
      '<small>' +
      count(person.photos.length, 'photo') +
      ' · ' +
      count(person.tags.length, 'interest') +
      ' · Online lookup ' +
      (person.online ? 'on' : 'off') +
      '</small>' +
      Object.entries(erasures)
        .map(([key, [title]]) => button('erase-' + key, title, 'data-option'))
        .join('') +
      '<small>Reset demo also removes saved display settings. Clearing local data cannot recall labels already sent for online lookup.</small>' +
      '<a class="data-option" href="/samples.html" target="_blank" rel="noopener">View sample profiles</a>' +
      button('reset', 'Reset demo', 'btn primary') +
      '</section>',
  )
}

async function installApp() {
  if (!installPrompt) {
    toast('Use your browser menu to add kinda. to your home screen.')
    return
  }
  const prompt = installPrompt
  installPrompt = null
  get('#install').hidden = true
  try {
    await prompt.prompt()
    const choice = await prompt.userChoice
    if (choice?.outcome === 'accepted') toast('kinda. added to your home screen')
    else get('#install').hidden = false
  } catch {
    get('#install').hidden = false
    toast('Could not open the install prompt. Try your browser menu instead.')
  }
}

function clearActivity() {
  clearTimeout(toastTimer)
  get('#notice').textContent = ''
  start = null
  demo = startDemo()
  shift = 0
  syncPack()
  renderUndo()
}

function clearVisit() {
  clearProfile(person)
  clearActivity()
  page = 'discover'
}

function run(action) {
  if (opening) return
  const before = page
  const [key, raw] = action.split('-')
  const i = Number(raw)
  const focus = document.activeElement?.dataset.action
  const cardEl = dialog.open ? dialog : app
  const target = cardEl.querySelector('.reaction select')?.value || 'Profile'
  const comment = cardEl.querySelector('.reaction textarea')?.value.trim() || ''
  if (key === 'like' && comment && (hasContact(comment) || /[<>]/.test(comment))) {
    cardEl.querySelector('.reaction').open = true
    cardEl.querySelector('.reaction small').textContent = 'Remove links, contact details and markup.'
    return
  }
  if (key === 'save') {
    const display = {
      mode: dialog.querySelector('input[name="mode"]:checked').value,
      dark: get('#dark').checked,
      reduce: get('#reduce').checked,
    }
    const changed = display.mode !== mode
    applyDisplay(display)
    dialog.close()
    dialog.replaceChildren()
    if (changed && page === 'discover') draw()
    if (!saveDisplay(display)) toast('Settings applied for this visit only.')
    get('#settings').focus({ preventScroll: true })
    return
  }
  if (dialog.open) dialog.close()
  dialog.replaceChildren()
  if (key === 'close') return
  if (key === 'privacy') return privacy()
  if (key === 'erase' && Object.hasOwn(erasures, raw)) {
    const [title, description] = erasures[raw]
    return modal(
      '<h2 id="modalTitle">' +
        title +
        '?</h2><p>' +
        description +
        '</p><div class="actions">' +
        button('privacy', 'Cancel') +
        button('delete-' + raw, title, 'btn primary') +
        '</div>',
    )
  }
  if (key === 'delete' && Object.hasOwn(erasures, raw)) {
    if (raw === 'photos') {
      clearPhotos(person)
      person.refreshPhotos?.()
    } else if (raw === 'profile') {
      clearProfile(person)
      draw()
    } else {
      clearActivity()
      if (page === 'me') {
        renderLikes()
      } else draw()
    }
    toast({ photos: 'Photos removed', profile: 'Profile cleared', activity: 'Activity cleared' }[raw])
    get('footer [data-action="privacy"]').focus({ preventScroll: true })
    return
  }
  if (key === 'info')
    return modal(
      '<h2 id="modalTitle">Try kinda.</h2><p>Open up to seven fictional cards. Packs arrive at 4:30 PM Central, oldest first. Keep two packs and earn up to one extra like per pack. Undo within 10 seconds. Finish a pack to pass on viewed cards and prioritize unseen cards if out of likes. Change views in Settings or pick interests in Me. Interest labels stay local unless you enable online lookup in Me. Your name, bio and pictures stay in this tab. No accounts or messaging. Refresh clears your profile and cards. Reset demo also clears saved settings.</p><p>Install kinda. from your browser menu to add it to your home screen. The demo shell stays available offline; profiles and activity are not saved offline.</p>' +
        button('tomorrow', 'Simulate next day', 'btn primary', demo.pending.size ? 'disabled' : '') +
        button('close', 'Close'),
    )
  if (key === 'reset')
    return modal(
      '<h2 id="modalTitle">Reset your demo?</h2><p>This clears your profile, photos and saved settings, then restores all seven cards and four likes.</p><div class="actions">' +
        button('close', 'Cancel') +
        button('confirm', 'Reset', 'btn primary') +
        '</div>',
    )
  if (key === 'tomorrow') {
    if (!demo.pending.size) {
      shift++
      advance(demo, releaseDay() + shift, rank)
      page = 'discover'
      draw()
    }
    return
  }
  if (key === 'finish')
    return modal(
      '<h2 id="modalTitle">Finish this pack?</h2><p>Viewed cards without a like will wait 30 days. ' +
        (!remaining(state) ? 'Unseen cards get priority next time.' : 'Unseen cards stay eligible.') +
        '</p>' +
        button('complete', 'Finish pack', 'btn primary') +
        button('close', 'Cancel'),
    )
  if (key === 'complete') {
    if (finish(demo)) next(demo, rank)
    draw()
    return
  }
  if (key === 'undo') {
    undo(demo, i, Date.now())
    if (page !== 'me') draw()
    else {
      renderUndo()
      renderLikes()
    }
    return
  }
  if (key === 'profile') return modal(profile(i), 'profileName')
  if (key === 'open') return openPack()
  if (key === 'install') return installApp()
  if (key === 'settings') return settings()
  if (key === 'confirm') {
    applyDisplay(null)
    clearVisit()
    if (!clearDisplay()) toast('Saved settings could not be cleared.')
  }
  if (['discover', 'matches', 'me'].includes(key)) page = key
  const backs =
    (key === 'flip' || key === 'all') && motion()
      ? [...app.querySelectorAll('.back')].filter((el) => key === 'all' || el.dataset.action === action)
      : []
  if (key === 'flip') state.seen.push(i)
  if (key === 'all') state.seen = [...ids]
  if (['like', 'pass', 'hide'].includes(key)) {
    if (!choose(demo, i, key, Date.now(), key === 'like' ? { target, comment } : {}))
      return toast('No likes left')
    if (!state.seen.includes(i)) state.seen.push(i)
  }
  draw()
  backs.forEach((back, index) => {
    const front = get('[data-action="profile-' + back.dataset.action.split('-')[1] + '"]')
    if (front) flip(front, back, index)
  })
  if (key === 'all') get('.card')?.focus({ preventScroll: true })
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
  const target = event.target.closest('.profile')
  if (!target || event.target.closest('.profile button, details, textarea, select')) return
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
  run((dx > 0 ? 'like-' : 'pass-') + target.dataset.id)
})
function undoButton(id) {
  const btn = document.createElement('button')
  btn.dataset.action = 'undo-' + id
  const x = demo.pending.get(id)
  btn.textContent =
    'Undo ' + { like: 'like', pass: 'pass', hide: 'dismissal' }[x.kind] + ' · ' + profiles[id][0]
  return btn
}
const tray = document.createElement('div')
tray.className = 'undo'
tray.setAttribute('aria-live', 'polite')
document.body.append(tray)
function renderUndo() {
  tray.replaceChildren(...[...demo.pending.keys()].map(undoButton))
}
let nextClockCheck = 0
function checkDay(now) {
  nextClockCheck = now + 1000
  return advance(demo, releaseDay() + shift, rank)
}
setInterval(() => {
  const now = Date.now()
  const final = [...demo.pending].filter(([, x]) => x.until <= now)
  if (final.length) {
    settle(demo, now)
    renderUndo()
    for (const [id, x] of final) {
      if (x.kind === 'like' && mutual.has(id))
        toast('Sample match with ' + profiles[id][0] + ' · See Matches')
      if (dialog.open && dialog.querySelector('article')?.dataset.id === String(id))
        modal(profile(id), 'profileName')
    }
    if (page === 'matches') draw()
    const tomorrow = get('dialog [data-action="tomorrow"]')
    if (tomorrow) tomorrow.disabled = !!demo.pending.size
    const finishBtn = get('[data-action="finish"]')
    if (finishBtn) finishBtn.disabled = !!demo.pending.size
  }
  if (!opening && !dialog.open && now >= nextClockCheck && checkDay(now)) {
    syncPack()
    if (page !== 'me') draw()
  }
}, 250)
// Discard private DOM and drafts before a page can enter the browser history cache.
window.addEventListener('pagehide', () => {
  if (dialog.open) dialog.close()
  dialog.replaceChildren()
  clearVisit()
  app.replaceChildren()
})
window.addEventListener('pageshow', (event) => {
  if (event.persisted) draw()
})
dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.replaceChildren()
})
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  installPrompt = event
  get('#install').hidden = false
})
window.addEventListener('appinstalled', () => {
  installPrompt = null
  get('#install').hidden = true
  toast('kinda. added to your home screen')
})
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('/service-worker.js', { scope: '/' })
    .catch(() => toast('Offline app setup failed. The demo still works while online.'))
}
applyDisplay(loadDisplay())
draw()
