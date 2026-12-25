import { blankProfile, clearProfile, mountEditor } from './editor.mjs'
export function element(tag, text, className) {
  const el = document.createElement(tag)
  if (text) el.textContent = text
  if (className) el.className = className
  return el
}
export function button(label, action, style = 'btn') {
  const el = element('button', label, style)
  el.type = 'button'
  el.onclick = action
  return el
}
export function surface(host) {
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
  const exit = find('[data-action=discover]')
  if (discover) exit.onclick = discover
  else exit.hidden = true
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
