import { blankProfile, clearProfile, mountEditor } from './editor.mjs'
import { bindWrapper, tear, deal, flip } from './pack.mjs'
import { icon, portrait } from './art.mjs'

const motion = () => !document.documentElement.classList.contains('reduce-motion') && !matchMedia('(prefers-reduced-motion: reduce)').matches && !!Element.prototype.animate
function element(tag, text, className) {
  const el = document.createElement(tag)
  if (text) el.textContent = text
  if (className) el.className = className
  return el
}
function button(label, action, style = 'btn') {
  const el = element('button', label, style)
  el.type = 'button'
  el.onclick = action
  return el
}
function surface(host) {
  const root = host.shadowRoot || host.attachShadow({ mode: 'open' })
  const app = element('div')
  const styles = ['cards.css', 'editor.css'].map(file => {
    const link = element('link')
    link.rel = 'stylesheet'
    link.href = '/' + file
    return link
  })
  root.replaceChildren(...styles, app)
  return app
}

export function editCard(host, profile, save, discover) {
  const app = surface(host)
  const person = blankProfile()
  const card = profile.card
  Object.assign(person, {
    name: profile.displayName, bio: profile.bio || '',
    tags: profile.interests.map(label => ({ label, matches: [] })),
    photos: [profile.photo, ...(card?.gallery ?? [])],
  })
  if (card) {
    person.style = [...card.style]
    person.color = person.style[0]
    person.answers = [...card.answers]
    person.questions = [...card.questions]
  }
  mountEditor(app, person, true)
  const find = selector => app.querySelector(selector)
  find('[data-action=discover]').onclick = discover
  const surname = element('input')
  surname.maxLength = 64
  surname.value = profile.lastName || ''
  const label = element('label', 'Last name · private', 'basic')
  label.append(surname)
  find('.basic').after(label)
  const choice = element('label', 'Consider my profile for discovery after review', 'online')
  const consent = element('input')
  consent.type = 'checkbox'
  consent.checked = profile.discoverable === true
  choice.prepend(consent)
  const practice = element('details')
  practice.append(element('summary', 'Private practice answers'))
  const prompts = [
    'My current obsession',
    'A song I never skip',
    'My ideal Saturday',
    'Something I want to learn',
    'My most underrated talent',
    'Ask me about…',
  ]
  const answers = prompts.map((prompt, i) => {
    const field = element('input')
    field.maxLength = 120
    field.value = profile.prompts?.[i] ?? ''
    const row = element('label', prompt, 'basic')
    row.append(field)
    practice.append(row)
    return field
  })
  const message = element('p')
  message.setAttribute('role', 'status')
  const submit = button('Save changes', async () => {
    if (person.loading || !person.photos.length) {
      message.textContent = 'Finish adding a cover photo before saving.'
      return
    }
    const fields = find('.edit-fields')
    fields.inert = true
    find('aside').inert = true
    message.textContent = 'Saving…'
    try {
      await save({
        displayName: person.name, lastName: surname.value, bio: person.bio,
        photo: person.photos[0], discoverable: consent.checked,
        prompts: answers.map(field => field.value),
        interests: person.tags.map(tag => tag.label),
        card: { style: person.style, answers: person.answers, questions: person.questions,
          gallery: person.photos.slice(1) },
      })
      message.textContent = 'Changes saved to your private profile.'
    } catch (error) {
      message.textContent = error.message || 'Could not save changes.'
    } finally {
      fields.inert = false
      find('aside').inert = false
    }
  }, 'btn primary')
  find('.edit-fields').append(practice, choice, submit, message)
  return () => {
    clearProfile(person)
    app.replaceChildren()
  }
}

export function discoverCards(host, profiles, fictional = false, onInteract = null) {
  const app = surface(host)
  const deck = profiles.slice(0, 7)
  const seen = new Set()
  const choices = new Map()
  const top = element('div', '', 'tools')
  const note = element('p', fictional ? 'Fictional profiles · Preview only' : 'Daily Seven', 'note')
  const grid = element('div', '', 'cards')
  let mode = 'Pack'
  let position = 0
  let opening = false
  let busy = false

  function detail(i) {
    const p = deck[i]
    const targetUid = typeof p.uid === 'string' ? p.uid : typeof p.id === 'string' ? p.id : ''
    const section = element('article', '', 'profile')
    if (p.photo?.startsWith('data:image/jpeg;base64,')) {
      const image = element('img')
      image.src = p.photo
      image.alt = ''
      section.append(image)
    } else if (fictional) section.innerHTML = p.sample?.cover || portrait(p.shape)
    section.append(
      element('h2', p.displayName),
      element('p', p.bio),
      element('p', p.interests.join(' · ')),
    )
    if (fictional && p.sample) {
      const story = element('div')
      story.innerHTML = p.sample.story
      section.append(story)
    }

    const status = element('p', '', 'note')
    status.setAttribute('role', 'status')
    const current = targetUid ? choices.get(targetUid) : ''
    if (current) {
      status.textContent = current === 'match' ? 'It’s a match!' : current === 'like' ? 'Liked' : 'Passed'
    }

    const controls = element('div', '', 'actions')
    if (!fictional && onInteract && targetUid && !current) {
      const passBtn = button('Pass', () => decide('pass'))
      const likeBtn = button('Like', () => decide('like'), 'btn primary')
      async function decide(action) {
        if (busy) return
        busy = true
        passBtn.disabled = true
        likeBtn.disabled = true
        status.textContent = action === 'like' ? 'Sending like…' : 'Saving…'
        try {
          const result = await onInteract(targetUid, action)
          if (!section.isConnected) return
          if (result?.matched) {
            choices.set(targetUid, 'match')
            status.textContent = 'It’s a match!'
          } else {
            choices.set(targetUid, action)
            status.textContent = action === 'like' ? 'Liked' : 'Passed'
          }
          passBtn.remove()
          likeBtn.remove()
        } catch (error) {
          if (!section.isConnected) return
          status.textContent = error.message || 'Could not save your choice.'
          passBtn.disabled = false
          likeBtn.disabled = false
        } finally {
          busy = false
        }
      }
      controls.append(passBtn, likeBtn)
    }

    controls.append(
      button('Previous', () => detail((i + deck.length - 1) % deck.length)),
      button('Next', () => detail((i + 1) % deck.length), 'btn primary'),
    )
    if (mode !== 'Swipe') controls.append(button('Back to cards', draw))
    let start
    section.onpointerdown = e => { start = e.clientX }
    section.onpointerup = e => {
      if (Math.abs(e.clientX - start) > 55) detail((i + (e.clientX < start ? 1 : deck.length - 1)) % deck.length)
    }
    position = i
    reveal.hidden = true
    grid.replaceChildren(section, status, controls)
  }

  function tile(p, i) {
    const hidden = mode === 'Pack' && !seen.has(i)
    const targetUid = typeof p.uid === 'string' ? p.uid : typeof p.id === 'string' ? p.id : ''
    const choice = targetUid ? choices.get(targetUid) : ''
    const caption = choice === 'match' ? '♥ Matched' : choice === 'like' ? '♥ Liked' : choice === 'pass' ? 'Passed' : 'View profile'
    const card = button('', () => {
      if (!hidden) return detail(i)
      seen.add(i)
      const front = tile(p, i)
      card.replaceWith(front)
      front.focus({ preventScroll: true })
      if (motion()) flip(front, card, 0)
      if (seen.size === deck.length) reveal.hidden = true
    }, hidden ? 'card back' : 'card')
    card.style.setProperty('--tint', ['#ffc0ce','#a9dfce','#cbbaff','#ffcf94','#a8d9ff'][i % 5])
    if (hidden) {
      card.setAttribute('aria-label', 'Reveal card ' + (i + 1))
      card.append(element('small', '0' + (i + 1)), document.querySelector('#wrapper').content.querySelector('.brand svg').cloneNode(true))
    } else {
      if (fictional) card.innerHTML = p.sample ? '<span class="stock">' + p.sample.cover + '<small>Stock photo</small></span>' : portrait(p.shape)
      else {
        const image = element('img')
        image.alt = ''
        image.src = p.photo
        card.append(image)
      }
      card.append(element('b', p.displayName), element('span', caption))
    }
    return card
  }

  const reveal = button('Reveal all', () => {
    for (const back of [...grid.querySelectorAll('.back')]) back.click()
  }, 'btn primary')

  function draw() {
    top.replaceChildren()
    for (const name of ['Pack', 'Grid', 'Swipe']) {
      top.append(button(name, () => { mode = name; draw() }, mode === name ? 'btn primary' : 'btn'))
    }
    reveal.hidden = mode !== 'Pack' || seen.size === deck.length
    app.replaceChildren(top, note, reveal, grid)
    if (mode === 'Swipe') return detail(position)
    grid.replaceChildren(...deck.map(tile))
  }

  const hero = element('section', '', 'hero')
  const intro = element('div', '', 'intro')
  const date = element('div', new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'short', day: 'numeric',
  }).format(new Date()), 'eyebrow')
  date.prepend(document.createRange().createContextualFragment(icon('discover')))
  const title = element('h1', 'Your Daily Seven')
  title.append(element('em', '.'))
  intro.append(date, title, element('p', deck.length ? deck.length + (fictional ? ' fictional profiles' : ' profiles') : 'No profiles available yet.'))
  const cta = element('div', '', 'cta')
  hero.append(intro, document.querySelector('#wrapper').content.cloneNode(true), cta)
  app.append(hero)
  const packet = hero.querySelector('.packet')
  packet.querySelector('.count').textContent = deck.length + ' CARDS'
  async function open(direction = 1, progress = 0) {
    if (!deck.length || opening) return
    opening = true
    const origin = packet.getBoundingClientRect()
    if (motion()) await tear(packet, direction, progress)
    if (!packet.isConnected) return
    draw()
    if (motion()) deal([...grid.children], origin)
    grid.firstElementChild.focus({ preventScroll: true })
  }
  packet.disabled = !deck.length
  const start = button('Open today’s pack →', () => open(), 'btn primary')
  start.disabled = !deck.length
  cta.append(start)
  if (deck.length) {
    bindWrapper(packet, open, motion)
    hero.onclick = event => { if (packet.contains(event.target)) void open() }
  }
} const reveal = button('Reveal all', () => {
    for (const back of [...grid.querySelectorAll('.back')]) back.click()
  }, 'btn primary')
  function draw() {
    top.replaceChildren()
    for (const name of ['Pack', 'Grid', 'Swipe']) {
      top.append(button(name, () => { mode = name; draw() }, mode === name ? 'btn primary' : 'btn'))
    }
    reveal.hidden = mode !== 'Pack' || seen.size === deck.length
    app.replaceChildren(top, note, reveal, grid)
    if (mode === 'Swipe') return detail(position)
    grid.replaceChildren(...deck.map(tile))
  }
  const hero = element('section', '', 'hero')
  const intro = element('div', '', 'intro')
  const date = element('div', new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'short', day: 'numeric',
  }).format(new Date()), 'eyebrow')
  date.prepend(document.createRange().createContextualFragment(icon('discover')))
  const title = element('h1', 'Your Daily Seven')
  title.append(element('em', '.'))
  intro.append(date, title, element('p', deck.length ? deck.length + (fictional ? ' fictional profiles' : ' profiles') : 'No profiles available yet.'))
  const cta = element('div', '', 'cta')
  hero.append(intro, document.querySelector('#wrapper').content.cloneNode(true), cta)
  app.append(hero)
  const packet = hero.querySelector('.packet')
  packet.querySelector('.count').textContent = deck.length + ' CARDS'
  async function open(direction = 1, progress = 0) {
    if (!deck.length || opening) return
    opening = true
    const origin = packet.getBoundingClientRect()
    if (motion()) await tear(packet, direction, progress)
    if (!packet.isConnected) return
    draw()
    if (motion()) deal([...grid.children], origin)
    grid.firstElementChild.focus({ preventScroll: true })
  }
  packet.disabled = !deck.length
  const start = button('Open today’s pack →', () => open(), 'btn primary')
  start.disabled = !deck.length
  cta.append(start)
  if (deck.length) {
    bindWrapper(packet, open, motion)
    hero.onclick = event => { if (packet.contains(event.target)) void open() }
  }

