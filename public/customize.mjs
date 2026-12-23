import { cardText, guardField, hasContact } from './safety.mjs'

export const prompts = [
  'We’d get along if…',
  'I could talk for hours about…',
  'My most controversial food opinion…',
  'My oddly specific green flag…',
  'My biggest irrational fear…',
  'The song I always replay…',
  'My ideal Saturday…',
]
export const intentions = [
  'A serious relationship',
  'Open to dating',
  'Friends first',
  'Something that develops naturally',
  'Still figuring it out',
]
const presets = {
  Classic: [1, 'Dots', 'Thin', 'Rounded', 'Classic'],
  Postcard: [0, 'Gradient', 'Double', 'Serif', 'Story'],
  Arcade: [2, 'Stripes', 'Bold', 'Mono', 'Compact'],
}
export function draft() {
  return {
    range: 'Any',
    traits: topics.map(() => [0, 0]),
    rules: ['Preferred', 'No preference', 'No preference'],
    answers: [''],
    goals: [],
    faith: '',
    explanation: '',
    showFaith: false,
    showExplanation: false,
    style: [...presets.Classic],
    approved: [],
    checkedCover: null,
  }
}
export function review(p) {
  if (p.photos.length < 2 || p.photos.length > 6) return 'Add 2–6 photos with a clear solo cover.'
  if (new Set(p.photos).size !== p.photos.length) return 'Choose different photos for each slot.'
  if ([p.name, p.bio, p.explanation, ...p.answers].some((text) => text && hasContact(text)))
    return 'Remove contact details or links from flagged fields.'
  if (!p.answers.some((a) => a.trim())) return 'Answer at least one prompt.'
  if (p.photos[0] !== p.checkedCover) return 'Cover change needs a new selfie check.'
  if (p.photos.some((photo, i) => p.approved[i] !== photo) || p.photos.length !== p.approved.length)
    return 'Photos awaiting review.'
  return 'Demo photos approved. No real verification performed.'
}
export function customize(view, p, repaint, account = false) {
  const find = (s) => view.querySelector(s)
  const card = find('.mycard'),
    fields = find('.edit-fields')
  const preview = document.createElement('div')
  preview.className = 'extras'
  find('.mywords').append(preview)
  function section(title, open = false) {
    const box = document.createElement('details')
    box.className = 'custom'
    box.open = open
    const head = document.createElement('summary')
    head.textContent = title
    box.append(head)
    fields.append(box)
    return box
  }
  function control(box, label, el) {
    const row = document.createElement('label')
    row.append(label, el)
    el.setAttribute('aria-label', label)
    box.append(row)
    return el
  }
  function select(box, label, options, value, change) {
    const el = control(box, label, document.createElement('select'))
    for (const option of options) el.add(new Option(option, option))
    el.value = value
    el.onchange = () => change(el.value)
    return el
  }
  function check(box, label, value, change) {
    const el = control(box, label, document.createElement('input'))
    el.type = 'checkbox'
    el.checked = value
    el.onchange = () => change(el.checked)
    return el
  }
  function action(box, title, fn) {
    const btn = document.createElement('button')
    btn.className = 'option'
    btn.textContent = title
    btn.onclick = fn
    box.append(btn)
    return btn
  }
  const style = section('Card studio')
  const preset = select(style, 'Theme', [...Object.keys(presets), 'Custom'], 'Custom', (name) => {
    if (!presets[name]) return
    p.style = [...presets[name]]
    p.color = p.style[0]
    repaint()
  })
  const choices = [
    ['Background', 'Dots', 'Gradient', 'Stripes', 'Plain'],
    ['Border', 'Thin', 'Double', 'Bold', 'None'],
    ['Font', 'Rounded', 'Serif', 'Mono'],
    ['Layout', 'Classic', 'Story', 'Compact'],
  ]
  const menus = choices.map(([label, ...opts], i) =>
    select(style, label, opts, p.style[i + 1], (v) => {
      p.style[i + 1] = v
      render()
    }),
  )
  const promptBox = section('Conversation starters · 1–5', true)
  const rows = document.createElement('div')
  promptBox.append(rows)
  const add = action(promptBox, '+ Add prompt', () => {
    if (p.answers.length >= 5) return
    p.answers.push('')
    drawRows()
    rows.lastChild.querySelector('textarea').focus()
  })
  p.questions ??= [prompts[0]]
  function drawRows() {
    rows.replaceChildren()
    p.answers.forEach((answer, i) => {
      p.questions[i] ??= prompts.find((t) => !p.questions.includes(t))
      const row = document.createElement('div')
      rows.append(row)
      select(
        row,
        'Prompt ' + (i + 1),
        prompts.filter((t) => !p.questions.includes(t) || p.questions[i] === t),
        p.questions[i],
        (v) => {
          p.questions[i] = v
          drawRows()
          render()
        },
      )
      const input = document.createElement('textarea')
      input.maxLength = 150
      input.rows = 2
      input.placeholder = 'Your answer'
      input.setAttribute('aria-label', 'Answer ' + (i + 1))
      input.value = answer
      input.oninput = () => {
        p.answers[i] = input.value
        render()
      }
      row.append(input)
      guardField(input, 'answer-warning-' + i)
      if (p.answers.length > 1)
        action(row, 'Remove', () => {
          p.questions.splice(i, 1)
          p.answers.splice(i, 1)
          drawRows()
          render()
        })
    })
    add.disabled = p.answers.length >= 5
  }
  drawRows()
  let accountRender
  if (account) {
    accountRender = () => {
      p.style[0] = p.color
      preset.value = Object.keys(presets).find(n => presets[n].every((v, i) => p.style[i] === v)) || 'Custom'
      menus.forEach((el, i) => (el.value = p.style[i + 1]))
      card.className = 'mycard ' + p.style.slice(1).map(v => 'style-' + v).join(' ')
      preview.replaceChildren()
      p.answers.forEach((answer, i) => {
        if (!cardText(answer)) return
        const line = document.createElement('div')
        line.textContent = p.questions[i] + ' ' + answer
        preview.append(line)
      })
    }
    return accountRender
  }
  const goals = section('Looking for · choose up to two')
  const controls = intentions.map((goal) =>
    check(goals, goal, p.goals.includes(goal), (on) => {
      p.goals = on ? [...p.goals, goal] : p.goals.filter((g) => g !== goal)
      render()
    }),
  )
  const faith = section('Religion · optional')
  select(faith, 'Affiliation', ['Prefer not to say', ...faiths], p.faith || 'Prefer not to say', (v) => {
    p.faith = v === 'Prefer not to say' ? '' : v
    render()
  })
  const note = control(faith, 'In your words · 150 characters', document.createElement('textarea'))
  note.maxLength = 150
  note.value = p.explanation
  guardField(note, 'explanation-warning')
  note.oninput = () => {
    p.explanation = note.value
    render()
  }
  check(faith, 'Show affiliation on card', p.showFaith, (v) => {
    p.showFaith = v
    render()
  })
  check(faith, 'Show explanation on card', p.showExplanation, (v) => {
    p.showExplanation = v
    render()
  })
  preferences(section, select, p)
  const box = section('Photo review simulator')
  box.append(
    'Use sample pictures only. No selfie or ID is collected. Approved photos stay below while replacements wait.',
  )
  const status = document.createElement('p'),
    gallery = document.createElement('div')
  status.setAttribute('role', 'status')
  gallery.className = 'approved'
  box.append(status, gallery)
  const simulate = action(box, 'Simulate selfie check', () => {
    p.checkedCover = p.photos[0]
    render()
  })
  const approve = action(box, 'Simulate photo approval', () => {
    p.approved = [...p.photos]
    render()
  })
  function render() {
    if (account) return accountRender()
    p.style[0] = p.color
    preset.value = Object.keys(presets).find((n) => presets[n].every((v, i) => p.style[i] === v)) || 'Custom'
    menus.forEach((el, i) => (el.value = p.style[i + 1]))
    card.className =
      'mycard ' +
      p.style
        .slice(1)
        .map((v) => 'style-' + v)
        .join(' ')
    controls.forEach((el) => (el.disabled = !el.checked && p.goals.length >= 2))
    preview.replaceChildren()
    const lines = [
      p.goals.join(' · '),
      p.showFaith && p.faith,
      p.showExplanation && cardText(p.explanation),
      ...p.answers.map((a, i) => cardText(a) && p.questions[i] + ' ' + a),
    ]
    for (const line of lines.filter(Boolean)) {
      const el = document.createElement('div')
      el.textContent = line
      preview.append(el)
    }
    status.textContent = review(p)
    simulate.hidden = p.photos.length < 2 || p.checkedCover === p.photos[0]
    approve.hidden = !status.textContent.startsWith('Photos awaiting')
    gallery.replaceChildren(
      ...p.approved.map((src, i) => {
        const img = new Image()
        img.src = src
        img.alt = 'Approved sample ' + (i + 1)
        return img
      }),
    )
  }
  return render
}

const topics = [
  ['Weekend plans', 'A quiet afternoon', 'A few close friends', 'A big group'],
  ['Planning ahead', 'Make it up as I go', 'A loose plan', 'Plan every detail'],
  ['Staying in touch', 'Occasional check-ins', 'Once a day', 'Frequent messages'],
  ['Trying new things', 'Familiar favorites', 'A mix of both', 'Always exploring'],
  ['When we disagree', 'Take time to think', 'Pause, then talk', 'Talk it through now'],
  ['Showing you care', 'Helpful gestures', 'Time together', 'Kind words'],
  ['What matters most', 'Creativity', 'Community', 'Learning'],
]
const faiths = [
  'Christianity',
  'Judaism',
  'Islam',
  'Hinduism',
  'Buddhism',
  'Sikhism',
  'Agnostic',
  'Atheist',
  'Spiritual',
  'Other',
]
export function sample(id) {
  return {
    goal: intentions[id % intentions.length],
    faith: faiths[id % faiths.length],
    age: 14 + (id % 5),
    answers: topics.map((_, index) => ((id * (index + 1) + Math.floor(id / 3) + index) % 3) + 1),
  }
}
export function fit(p, id) {
  const other = sample(id)
  const sameGoal = p.goals.includes(other.goal)
  const facts = sameGoal ? ['Both looking for ' + other.goal.toLowerCase()] : []
  const matched = [sameGoal, p.faith === other.faith, p.range === 'Any' || String(other.age) === p.range]
  const enabled = [p.goals.length > 0, !!p.faith, p.range !== 'Any']
  let points = 0
  for (const [i, rule] of p.rules.entries()) {
    if (!enabled[i] || rule === 'No preference') continue
    if (!matched[i] && rule === 'Dealbreaker') return null
    if (matched[i]) points += 2
  }
  p.traits.forEach(([own, wanted], i) => {
    if (!own || !wanted) return
    const same = own === other.answers[i]
    if (same === (wanted === 1)) {
      points++
      if (same && i < 2) facts.push('Both chose “' + topics[i][own] + '”')
    }
  })
  return { points, facts }
}
function preferences(section, select, p) {
  const box = section('Private preferences')
  box.append(
    'These choices affect future sample packs. Age refers to fictional cards. Choose an intention or affiliation first to use those filters.',
  )
  select(box, 'Preferred age', ['Any', '14', '15', '16', '17', '18'], p.range, (v) => (p.range = v))
  ;['Shared intention', 'Same religion', 'Age preference strength'].forEach((t, i) => {
    select(box, t, ['No preference', 'Preferred', 'Dealbreaker'], p.rules[i], (v) => (p.rules[i] = v))
  })
  const questions = section('Seven quick questions')
  questions.append(
    'Pick your answer and who you click with. Only shared weekend and planning answers appear as reasons.',
  )
  for (const [i, [label, ...options]] of topics.entries()) {
    const own = ['Skip', ...options],
      want = ['Either', 'Similar', 'Different']
    select(questions, label, own, own[p.traits[i][0]], (v) => (p.traits[i][0] = own.indexOf(v)))
    select(
      questions,
      label + ' · I prefer',
      want,
      want[p.traits[i][1]],
      (v) => (p.traits[i][1] = want.indexOf(v)),
    )
  }
}
