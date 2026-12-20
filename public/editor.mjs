import { cardText, guardField } from './safety.mjs'
import { draft, customize } from './customize.mjs'
import { portrait, icon } from './art.mjs'
import { clean, key, suggestions } from './interests.mjs'

const limit = 6
const colors = ['#ffc3ce', '#c6b7ff', '#abe3cf', '#ffd693', '#addeff']
const colorNames = ['Cherry', 'Lilac', 'Mint', 'Apricot', 'Sky']
const plus =
  '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14M12 5v14"/></svg>'
const camera =
  '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M2 7h5l2-3h6l2 3h5v13H2Z"/><circle cx="12" cy="13" r="4"/></svg>'

export function blankProfile() {
  return {
    ...draft(),
    name: '',
    bio: '',
    photos: [],
    color: 1,
    current: 0,
    offset: 0,
    tags: [],
    loading: false,
  }
}

function chip(text, className, action) {
  const element = document.createElement(action ? 'button' : 'span')
  element.className = className
  element.textContent = text
  if (action) element.onclick = action
  return element
}

async function lookup(tag) {
  tag.status = 'loading'
  try {
    const result = await fetch('/api/interest-matches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tag.label),
      credentials: 'same-origin',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(8000),
    })
    if (!result.ok) throw Error()
    const matches = await result.json()
    if (
      !Array.isArray(matches) ||
      !matches.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isInteger))
    )
      throw Error()
    tag.matches = matches
    tag.status = 'ready'
  } catch {
    tag.status = 'offline'
  }
}

export function connections(tags, person, interests) {
  return interests.flatMap((label, slot) => {
    const exact = tags.find((tag) => key(tag.label) === key(label))
    const similar = tags.find((tag) => tag.matches.some(([p, s]) => p === person && s === slot))
    if (exact) return [label]
    if (similar) return [similar.label + ' ↔ ' + label]
    return []
  })
}

async function localPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
    throw Error()
  const img = new Image()
  const url = URL.createObjectURL(file)
  try {
    img.src = url
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 40000000)
      throw Error()
    const scale = Math.min(1, 1080 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.86)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function mountEditor(root, person) {
  root.innerHTML = `
  <section class="editor">
    <div class="edit-title"><h1>My profile<em>.</em></h1>
      <button class="btn primary" data-action="discover">See cards ${icon('arrow')}</button>
    </div>
    <div class="edit-body">
      <aside>
        <div class="mycard">
          <div class="mycover">
            <div class="photo-content"></div>
            <div class="viewlabel">Live preview</div>
            <div class="photo-switch"></div>
          </div>
          <div class="mywords"><h2></h2><p></p><div class="mytags"></div></div>
        </div>
        <div class="colors" aria-label="Card color"></div>
        <p class="private-note">Demo only. Your name, photos and bio stay in this tab. Refresh to clear your profile.</p>
      </aside>
      <div class="edit-fields">
        <div class="field-heading"><h3>Photos</h3><small class="photo-count"></small></div>
        <div class="photo-slots"></div>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label="Choose photos">
        <div class="photo-help" role="status"></div>
        <div class="basic"><label for="first-name">First name</label><input id="first-name" placeholder="What do you go by?" autocomplete="off" maxlength="32"/></div>
        <div class="field-heading"><label for="bio">Bio</label><small id="bio-count"></small></div>
        <textarea id="bio" rows="3" maxlength="300" placeholder="What could you talk about for hours?"></textarea>
        <div class="field-heading"><label for="interest">Interests</label><small class="tag-count"></small></div>
        <div class="composer">
          <input id="interest" maxlength="36" autocomplete="off" placeholder="Add your own, like bass" aria-describedby="interest-help"/>
          <button class="insert" aria-label="Add interest">${plus} Add</button>
        </div>
        <p id="interest-help">Only the interests you add go to the server to find similar hobbies. Your words stay on your card.</p>
        <div class="tag-list"></div>
        <div class="lookup-state" role="status"></div>
        <div class="field-heading suggested"><h4>Suggested interests</h4><button class="more">Show more</button></div>
        <div class="options"></div>
      </div>
    </div>
  </section>`
  const view = root.querySelector('.editor')
  const find = (s) => view.querySelector(s)
  const name = find('#first-name'),
    bio = find('#bio'),
    input = find('#interest'),
    picker = find('[type=file]')
  name.value = person.name
  bio.value = person.bio
  guardField(name, 'name-warning')
  guardField(bio, 'bio-warning')
  function words() {
    renderCard()
    find('.mywords h2').textContent = cardText(person.name) || 'You'
    find('.mywords p').textContent = cardText(person.bio) || 'Add a bio to tell your story.'
    find('#bio-count').textContent = person.bio.length + ' / 300'
    find('.mytags').replaceChildren(...person.tags.map((t) => chip(t.label, 'badge')))
  }
  name.oninput = () => {
    person.name = name.value
    words()
  }
  bio.oninput = () => {
    person.bio = bio.value
    words()
  }

  const renderCard = customize(view, person, photos)
  function photos() {
    renderCard()
    const list = person.photos
    const cover = find('.photo-content')
    const controls = find('.photo-switch')
    const row = find('.photo-slots')
    find('.mycard').style.setProperty('--cover-color', colors[person.color])
    find('.mycover').style.setProperty('--cover', colors[person.color])
    find('.colors').replaceChildren(
      ...colors.map((color, i) => {
        const dot = chip('', 'shade', () => {
          person.color = i
          photos()
        })
        dot.setAttribute('aria-label', colorNames[i] + ' card color')
        dot.setAttribute('aria-pressed', person.color === i)
        dot.style.background = color
        return dot
      }),
    )
    controls.replaceChildren()
    if (!list.length) cover.innerHTML = portrait('cat')
    else {
      const selected = new Image()
      selected.alt = 'Photo ' + (person.current + 1)
      selected.src = list[person.current]
      cover.replaceChildren(selected)
      if (list.length > 1)
        list.forEach((_, i) => {
          const btn = chip('', 'step', () => {
            person.current = i
            photos()
          })
          btn.setAttribute('aria-label', 'Show photo ' + (i + 1))
          btn.setAttribute('aria-pressed', i === person.current)
          controls.append(btn)
        })
    }
    find('.photo-count').textContent = list.length + ' / ' + limit
    row.replaceChildren()
    for (let i = 0; i < limit; i++) {
      const slot = document.createElement('div')
      slot.className = 'slot'
      if (!list[i]) {
        const add = chip('', 'addpic', () => picker.click())
        add.innerHTML = i === list.length ? camera : plus
        add.disabled = person.loading
        add.setAttribute('aria-label', 'Add photo ' + (i + 1))
        slot.append(add)
      } else {
        const show = chip('', 'showpic', () => {
          person.current = i
          photos()
        })
        const img = new Image()
        img.alt = 'Preview photo ' + (i + 1)
        img.src = list[i]
        show.append(img)
        if (i === person.current) slot.classList.add('activepic')
        if (!i) show.append(chip('Cover', 'coverlabel'))
        const remove = chip('×', 'remove', () => {
          const [removed] = list.splice(i, 1)
          person.approved = person.approved.filter((src) => src !== removed)
          if (i === 0) person.checkedCover = null
          person.current = 0
          photos()
        })
        remove.setAttribute('aria-label', 'Remove photo ' + (i + 1))
        slot.append(show, remove)
      }
      row.append(slot)
    }
    const help = find('.photo-help')
    help.textContent = person.loading
      ? 'Preparing photos…'
      : '2–6 samples · Solo cover · JPG, PNG or WebP up to 10 MB'
    if (person.current) {
      help.replaceChildren(
        chip('Make this my cover', 'link-btn', () => {
          list.unshift(...list.splice(person.current, 1))
          person.checkedCover = null
          person.current = 0
          photos()
        }),
      )
    }
  }
  picker.onchange = async () => {
    const files = Array.from(picker.files)
    picker.value = ''
    if (person.loading || !files.length) return
    person.loading = true
    photos()
    let skipped = 0,
      duplicates = 0
    try {
      for (const file of files) {
        if (person.photos.length >= limit) {
          skipped++
          continue
        }
        try {
          const photo = await localPhoto(file)
          if (person.photos.includes(photo)) duplicates++
          else person.photos.push(photo)
        } catch {
          skipped++
        }
      }
    } finally {
      person.loading = false
      person.refreshPhotos?.()
      if (skipped || duplicates) person.photoError?.(skipped, duplicates)
    }
  }
  person.refreshPhotos = () => {
    if (view.isConnected) photos()
  }
  person.photoError = (skipped, duplicates) => {
    if (!view.isConnected) return
    const messages = []
    if (duplicates) messages.push('Already added. Choose a different photo.')
    if (skipped) messages.push(skipped + ' skipped. Choose up to 6 JPG, PNG or WebP files up to 10 MB each.')
    find('.photo-help').append(chip(messages.join(' '), 'photo-warning'))
  }

  const status = find('.lookup-state')
  function retry(tag) {
    const pending = lookup(tag)
    tags()
    pending.then(() => person.refreshTags?.())
  }
  function add(raw, manual = false) {
    const label = clean(raw)
    if (!label) {
      status.textContent = 'Use a hobby name without links or contact details.'
      return
    }
    if (person.tags.some((t) => key(t.label) === key(label))) {
      status.textContent = 'Already on your card.'
      return
    }
    if (person.tags.length >= 12) {
      status.textContent = 'Remove an interest to add another.'
      return
    }
    const tag = { label, matches: [] }
    person.tags.push(tag)
    if (manual) {
      input.value = ''
      input.focus()
    }
    retry(tag)
  }
  function tags() {
    words()
    find('.tag-count').textContent = person.tags.length + ' / 12'
    find('.tag-list').replaceChildren(
      ...person.tags.map((t, i) => {
        const btn = chip(t.label + ' ×', 'chosen', () => {
          person.tags.splice(i, 1)
          tags()
        })
        btn.setAttribute('aria-label', 'Remove ' + t.label)
        return btn
      }),
    )
    status.replaceChildren()
    const failed = person.tags.filter((t) => t.status === 'offline')
    if (failed.length)
      status.append(
        'Some interests only match exact words. ',
        chip('Retry', 'link-btn', () => failed.forEach(retry)),
      )
    else if (person.tags.some((t) => t.status === 'loading'))
      status.textContent = 'Finding related interests…'
    else if (person.tags.length) {
      const count = new Set(person.tags.flatMap((t) => t.matches.map(([id]) => id))).size
      status.textContent = count
        ? count + ' sample ' + (count === 1 ? 'profile shares' : 'profiles share') + ' a similar interest.'
        : 'No overlap with the sample cards yet.'
    }
    const choices = suggestions.filter((t) => !person.tags.some((tag) => key(t) === key(tag.label)))
    const start = person.offset % choices.length
    const visible = choices.slice(start).concat(choices.slice(0, start)).slice(0, 8)
    find('.options').replaceChildren(...visible.map((t) => chip('+ ' + t, 'option', () => add(t))))
  }
  person.refreshTags = () => {
    if (view.isConnected) tags()
  }
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault()
      add(input.value, true)
    }
  }
  find('.insert').onclick = () => add(input.value, true)
  find('.more').onclick = () => {
    person.offset = (person.offset + 8) % suggestions.length
    tags()
  }
  photos()
  tags()
}
