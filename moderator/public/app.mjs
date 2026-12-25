import { preview, call } from './client.mjs'

const $ = selector => document.querySelector(selector)
const login = $('#login'), work = $('#work'), status = $('#status')
const tabs = [...document.querySelectorAll('[data-type]')]
let nextPage = null
let token, photo, timeout, idle, generation = 0, type = 'photo', pending = []
let reportStatus = 'open'
function node(tag, text = '') {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
function button(label, click) {
  const el = node('button', label)
  el.type = 'button'
  el.onclick = click
  return el
}
function reset(message = '') {
  clearTimeout(timeout)
  work.removeAttribute('aria-busy')
  work.replaceChildren()
  if (photo) URL.revokeObjectURL(photo)
  photo = null
  status.textContent = message
  return ++generation
}
function signOut(message = '') {
  token = null
  nextPage = null
  pending = []
  clearTimeout(idle)
  reset(message)
  login.reset()
  login.hidden = preview
  $('#exit').hidden = $('#queue').hidden = true
  login.querySelector('button').disabled = false
}
function touch() {
  if (!token) return
  clearTimeout(idle)
  idle = setTimeout(() => signOut('Session timed out. Sign in again.'), 600000)
}
for (const event of ['keydown', 'pointerdown']) document.addEventListener(event, touch)
window.addEventListener('pagehide', () => signOut())
$('#exit').onclick = () => signOut()
login.onsubmit = async event => {
  event.preventDefault()
  const id = reset('Signing in…')
  const input = Object.fromEntries(new FormData(login))
  login.reset()
  login.querySelector('button').disabled = true
  try {
    const result = await call('login', input)
    if (generation !== id) return
    if (!result.idToken) throw new Error()
    token = result.idToken
    touch()
    start()
  } catch (error) {
    if (generation === id) signOut(error.status === 429 ? 'Too many attempts. Try again later.' :
      'Could not sign in. Check your credentials and reviewer access.')
  }
}
function start() {
  login.hidden = true
  $('#exit').hidden = preview
  $('#queue').hidden = false
  refresh()
}
function failure(id, error) {
  if (generation !== id) return
  if (error.status === 409) return reset('The case changed, is assigned elsewhere or needs an independent reviewer. Refresh the queue.')
  if (error.status === 401) return signOut('Session expired. Sign in again.')
  if (error.status === 403) {
    if (type === 'school') return reset('School review requires separate campus authorization. Check your assigned access.')
    return reset('Reviewer access could not be verified. Sign out and sign back in with a verified staff account.')
  }
  reset(error.status === 429 ? 'Too many requests. Wait a minute before refreshing.' :
    'Could not complete the request. Refresh to check the latest status.')
}
function selectFilter(name, options) {
  const control = node('select')
  control.setAttribute('aria-label', name)
  for (const [value, label] of options) control.add(new Option(label, value))
  return control
}

function showHistory(entries) {
  if (!entries.length) return reset('No recent audit events. Refresh to check again.')
  reset()
  const card = node('article')
  const heading = node('h1', 'Recent review activity')
  heading.tabIndex = -1
  card.append(heading, node('p', 'Latest events from the past 90 days. An attempt does not confirm a decision.'))
  const denials = entries.filter(entry => entry.action === 'restriction-denied' && entry.at >= Date.now() - 3600000)
  if (denials.length >= 3) {
    const warning = node('strong', denials.length + ' restriction attempts denied in the last hour. Check for expired sessions or unauthorized activity.')
    warning.setAttribute('role', 'alert')
    card.append(warning)
  }
  const filters = node('div')
  filters.className = 'filters'
  const search = node('input')
  search.type = 'search'
  search.autocomplete = 'off'
  search.placeholder = 'Staff ID or action'
  search.setAttribute('aria-label', 'Search recent events')
  const actions = selectFilter('Filter by action', [['','All actions'],
    ...[...new Set(entries.map(entry => entry.action))].sort().map(action => [action, action])])
  const period = selectFilter('Time range', [['90','90 days'],['7','Last 7 days'],['1','Last 24 hours']])
  const counts = node('p')
  counts.setAttribute('role','status')
  filters.append(search, actions, period)
  card.append(filters, counts)
  const list = node('ol')
  list.className = 'audit-log'
  for (const entry of entries) {
    const row = node('li')
    row.append(node('b', entry.action), node('small', new Date(entry.at).toLocaleString()),
      node('p', 'Staff ID · ' + entry.actor))
    list.append(row)
  }
  function filter() {
    const term = search.value.trim().toLowerCase()
    let count = 0
    entries.forEach((entry, index) => {
      const match = (entry.action + ' ' + entry.actor).toLowerCase().includes(term) &&
        (!actions.value || entry.action === actions.value) && entry.at >= Date.now() - Number(period.value) * 86400000
      list.children[index].hidden = !match
      if (match) count++
    })
    download.disabled = !count
    counts.textContent = count + ' of ' + entries.length + ' recent events'
  }
  search.oninput = actions.onchange = period.onchange = filter
  const download = button('Export visible audit events', async () => {
    const selected = entries.filter((_, i) => !list.children[i].hidden)
      .map(({ actor, action, at }) => ({ actor, action, at }))
    if (!selected.length || !confirm('Download staff IDs and actions to this device? Keep the file private.')) return
    const id = generation
    const controls = [download, search, actions, period]
    for (const control of controls) control.disabled = true
    try {
      const result = await call('privacy', { action: 'authorize-export' }, token)
      if (id !== generation || document.hidden) return
      if (result.status !== 'authorized') throw new Error()
    } catch (error) {
      failure(id, error)
      return
    } finally {
      if (id === generation) for (const control of controls) control.disabled = false
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(selected, null, 2)], { type: 'application/json' }))
    link.download = 'review-events.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  })
  filter()
  card.append(download, list)
  work.append(card)
  heading.focus()
  timeout = setTimeout(() => reset('History closed for privacy. Refresh to reopen.'), 300000)
}
function showMaintenance(data) {
  reset()
  const card = node('article')
  const title = node('h1', 'Retention status')
  title.tabIndex = -1
  card.append(title)
  if (data.integrity) card.append(node('p', data.integrity.checked + ' deletion links checked · ' + data.integrity.mismatches + ' mismatches'))
  if (data.recovery) card.append(node('p', 'Retries · ' + data.recovery.completed + ' completed · ' +
    data.recovery.failed + ' failed · ' + data.recovery.blocked + ' blocked' + (data.recovery.capped ? ' · batch full' : '')))
  if (data.integrity?.mismatches || data.recovery?.failed || data.recovery?.blocked || data.closures?.stalled || data.stale) {
    const warning = node('strong', 'Operator review needed. Check the closure ledger before retrying.')
    warning.setAttribute('role', 'alert')
    card.append(warning)
  }
  if (data.closures?.stalled) card.append(node('p', 'Check account recovery. ' + data.closures.stalled + ' deletions have waited at least 15 minutes or lack a start time.'))
  if (data.closures?.capped) card.append(node('p', 'Only the first 101 pending deletions were checked.'))
  if (data.state === 'unknown') {
    card.append(node('p', 'No scheduled run recorded. Ask an administrator to check scheduling and permissions.'))
  } else {
    const applied = data.mode === 'apply'
    card.append(node('h2', (applied ? 'Cleanup' : 'Dry run') + ' · ' + data.state),
      node('p', 'Started ' + new Date(data.started).toLocaleString()))
    if (data.finished) card.append(node('p', 'Finished ' + new Date(data.finished).toLocaleString()))
    if (data.state === 'complete') {
      card.append(node('p', data.records + (applied ? ' expired records removed.' : ' expired records identified. No records removed.')))
    }
    if (data.fullBatch) card.append(node('p', 'At least one batch reached its limit. More records may remain.'))
    if (data.stale || data.state === 'incomplete') card.append(node('p', 'Needs attention. Ask an administrator to check the latest job before retrying.'))
  }
  work.append(card)
  title.focus()
  timeout = setTimeout(closePrivateView, 300000)
}

function showReports(reports, message = '') {
  reset(message)
  const card = node('article')
  const heading = node('h1', 'User reports')
  heading.tabIndex = -1

  const filters = node('div')
  filters.className = 'filters'
  const statusFilter = selectFilter('Report status', [
    ['open', 'Open'],
    ['action_taken', 'Action taken'],
    ['dismissed', 'Dismissed'],
  ])
  statusFilter.value = reportStatus
  statusFilter.onchange = () => {
    reportStatus = statusFilter.value
    refresh()
  }
  filters.append(statusFilter)
  card.append(heading, filters)

  if (!reports.length) {
    card.append(node('p', `No ${reportStatus.replace('_', ' ')} reports.`))
    work.append(card)
    heading.focus()
    timeout = setTimeout(closePrivateView, 300000)
    return
  }

  const list = node('div')
  list.className = 'case-list'
  for (const report of reports) {
    const row = button('', () => showReportDetail(report))
    const label = (report.reason || 'report').replaceAll('_', ' ')
    row.append(
      node('b', label),
      node('small', `${report.status || reportStatus} · ${report.createdAt ? new Date(report.createdAt).toLocaleString() : ''}`),
    )
    list.append(row)
  }
  card.append(list)
  work.append(card)
  heading.focus()
  timeout = setTimeout(closePrivateView, 300000)
}

function showReportDetail(report) {
  reset()
  const card = node('article')
  const reportId = report.id || report.reportId
  const heading = node('h1', `Report · ${(report.reason || 'unknown').replaceAll('_', ' ')}`)
  heading.tabIndex = -1
  card.append(
    heading,
    node('p', `Status: ${report.status || reportStatus}`),
  )
  if (report.reporterUid) card.append(node('p', `Reporter ID: ${report.reporterUid}`))
  if (report.targetUid) card.append(node('p', `Reported user ID: ${report.targetUid}`))
  if (report.matchId) card.append(node('p', `Match ID: ${report.matchId}`))
  if (report.details) card.append(node('p', `Details: ${report.details}`))
  if (report.notes) card.append(node('p', `Reviewer notes: ${report.notes}`))

  const actions = node('footer')
  actions.append(button('Back to reports', () => refresh()))

  if ((report.status || reportStatus) === 'open' && !preview) {
    const notesLabel = node('label', 'Reviewer notes (optional, max 500 chars)')
    const notes = node('textarea')
    notes.maxLength = 500
    notes.rows = 3
    notesLabel.append(notes)
    card.append(notesLabel)

    async function resolve(resolution) {
      const cleanNotes = notes.value.trim()
      if (/[<>]/.test(cleanNotes)) {
        status.textContent = 'Remove angle brackets from notes.'
        return
      }
      if (!confirm(resolution === 'action_taken'
        ? 'Mark this report as action taken?'
        : 'Dismiss this report?')) return
      const id = reset('Saving resolution…')
      try {
        const response = await fetch('/api/moderation', {
          method: 'POST',
          cache: 'no-store',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ reportId, resolution, notes: cleanNotes }),
        })
        const data = await response.json().catch(() => ({}))
        if (id !== generation) return
        if (!response.ok) {
          const error = new Error(data.error || 'Could not resolve report.')
          error.status = response.status
          throw error
        }
        refresh('Report resolved.')
      } catch (error) {
        failure(id, error)
      }
    }

    actions.append(
      button('Dismiss', () => resolve('dismissed')),
      button('Action taken', () => resolve('action_taken')),
    )
  }

  card.append(actions)
  work.append(card)
  heading.focus()
  timeout = setTimeout(closePrivateView, 300000)
}

async function refresh(message = '', after = null) {
  const id = reset(type === 'history' ? 'Loading audit history…' :
    type === 'maintenance' ? 'Checking retention…' : 'Loading queue…')
  work.setAttribute('aria-busy', 'true')
  pending = []
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(type === tab.dataset.type))
  try {
    if (type === 'maintenance') {
      const data = await call('privacy', { action: 'maintenance' }, token)
      if (id === generation) showMaintenance(data)
      return
    }
    if (type === 'reports') {
      if (preview) {
        if (id === generation) showReports([], message || 'Preview mode · No live reports.')
        return
      }
      const response = await fetch(`/api/moderation?status=${encodeURIComponent(reportStatus)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
      const data = await response.json().catch(() => ({}))
      if (id !== generation) return
      if (!response.ok) {
        const error = new Error(data.error || 'Could not load reports.')
        error.status = response.status
        throw error
      }
      showReports(Array.isArray(data.reports) ? data.reports : [], message)
      return
    }
    const data = type === 'history'
      ? await call('privacy', { action: 'history' }, token)
      : type === 'resolved'
        ? await call('privacy', { action: 'resolved', ...(after ? { after } : {}) }, token)
        : await call(type, after ? { action: 'page', after } : null, token)
    if (id !== generation) return
    if (type === 'history') return showHistory(data.entries)
    nextPage = data.next || null
    pending = data.requests
    if (type === 'privacy' || type === 'resolved') return showQueue(message)
    show(0, message)
  } catch (error) {
    if (id === generation && error.status === 503 && type === 'school') {
      reset('School checks unavailable. Age and enrollment review requires an authorized school source.')
    } else failure(id, error)
  }
}
for (const tab of tabs) tab.onclick = () => { type = tab.dataset.type; refresh() }
$('#refresh').onclick = () => refresh()
function closePrivateView() {
  pending = []
  nextPage = null
  reset('Case closed for privacy. Refresh to reopen.')
}
function showQueue(message = '') {
  reset(message)
  if (!pending.length && !nextPage) return reset(message + (type === 'resolved' ? ' No recent resolutions.' : ' No pending requests.'))
  const card = node('article')
  const heading = node('h1', type === 'resolved' ? 'Recent resolutions' : 'Safety & help')
  heading.tabIndex = -1
  const filters = node('div')
  filters.className = 'filters'
  const category = selectFilter('Category', [['','All categories'],
    ...['safety','privacy','support','deletion','appeal'].map(kind => [kind, kind])])
  const state = selectFilter('Case status', [['','All requests'],['escalated','Escalated'],['mine','Assigned to me'],['available','Unassigned']])
  filters.append(category)
  if (type !== 'resolved') filters.append(state)
  const rows = node('div')
  rows.className = 'case-list'
  const summary = node('p')
  summary.setAttribute('role', 'status')
  const visible = []
  const empty = node('div')
  empty.className = 'empty-results'
  empty.append(node('p', 'No matching cases in this batch.'), button('Clear filters', () => {
    category.value = state.value = severity.value = ''
    filter()
    category.focus()
  }))
  function openCase(position) {
    reset()
    const selected = visible[position]
    const back = () => {
      reset()
      work.append(card)
      selected.row.focus()
      timeout = setTimeout(closePrivateView, 300000)
    }
    const next = visible.length > 1 ? () => openCase((position + 1) % visible.length) : null
    showHelp(selected.item, node('article'), back, next)
  }
  function filter() {
    visible.length = 0
    const fragment = document.createDocumentFragment()
    let count = 0
    pending.forEach(item => {
      if (severity.value && priority(item) !== Number(severity.value)) return
      if (category.value && category.value !== item.kind) return
      if (state.value && ![item.assignment, item.state].includes(state.value)) return
      const position = visible.length
      const row = button('', () => openCase(position))
      visible.push({ item, row })
      row.append(node('b', item.dangerReported ? 'Danger reported · ' + item.topic : item.topic || item.kind), node('small',
        item.state + ' · ' + new Date(item.updated || item.created).toLocaleString()))
      if (type !== 'resolved') row.append(node('span', item.assignment === 'mine' ? 'Mine' :
        item.assignment === 'busy' ? 'Assigned' : 'Available'))
      if (item.state === 'escalated') row.className = 'urgent'
      fragment.append(row)
      count++
    })
    rows.replaceChildren(fragment)
    empty.hidden = count > 0 || !pending.length
    summary.textContent = count + ' of ' + pending.length + ' in this batch'
  }
  category.onchange = state.onchange = filter
  const priority = item => item.dangerReported || item.topic === 'Threat or immediate danger' ? 3 :
    item.state === 'escalated' || item.kind === 'safety' ? 2 : Date.now() - item.created > 86400000 ? 1 : 0
  const severity = selectFilter('Priority', [['','All priorities'],['3','Immediate'],['2','High'],['1','Waiting over a day'],['0','Routine']])
  filters.append(severity)
  severity.onchange = filter
  const workload = node('p', 'This batch · ' + pending.filter(i => i.assignment === 'mine').length +
    ' mine · ' + pending.filter(i => i.assignment === 'busy').length + ' assigned elsewhere · ' +
    pending.filter(i => i.kind === 'appeal').length + ' appeals · ' +
    pending.filter(i => priority(i) === 3).length + ' immediate')
  pending.sort((a,b) => priority(b) - priority(a) || a.created - b.created)
  filter()
  card.append(heading)
  if (type !== 'resolved') card.append(workload)
  card.append(filters, summary, empty, rows)
  if (nextPage) card.append(button('Next batch', () => refresh('', nextPage)))
  work.append(card)
  heading.focus()
  timeout = setTimeout(closePrivateView, 300000)
}

function showHelp(item, card, returnToList, next) {
  const heading = node('h1', item.kind + ' · ' + item.state)
  card.append(heading, node('p', 'Account ID · ' + item.uid),
    node('p', 'Received ' + new Date(item.created).toLocaleString()),
    node('p', 'Escalation flags this case here. Follow your incident procedure separately. Marking reviewed does not erase an account or change a verification decision.'))
  if (item.dangerReported) card.append(node('strong', 'This case previously reported a threat or immediate danger.'))
  if (item.topic) card.append(node('p', 'Topic · ' + item.topic))
  if (item.events?.length) {
    const history = node('ol')
    for (const event of item.events) history.append(node('li', event.action + ' · ' + new Date(event.at).toLocaleString()))
    card.append(node('h2', 'Case activity'), history)
  }
  if (item.reply) card.append(node('p', item.reply))
  const back = button('Back to list', returnToList)
  if (item.state === 'reviewed' || item.assignment === 'busy') {
    if (item.assignment === 'busy') card.append(node('p','Another reviewer has this case. Refresh for updates.'))
    card.append(back)
    work.append(card)
    back.focus()
    timeout = setTimeout(closePrivateView, 300000)
    return
  }
  const reply = node('select')
  reply.setAttribute('aria-label', 'Response when marking reviewed')
  reply.add(new Option('Review completed', 'reviewed'))
  reply.add(new Option('More information needed via school office', 'followup'))
  if (item.kind === 'appeal') {
    reply.add(new Option('Original decision stands', 'unchanged'))
    reply.add(new Option('Another review requested', 'recheck'))
  }
  if (item.kind === 'safety') reply.add(new Option('Safety follow-up advice', 'safety'))
  card.append(node('p', 'Response visible to the requester when reviewed'), reply)
  const actions = node('footer')
  async function record(action) {
    if (action === 'reviewed' && !confirm('Finish review and remove from this queue?')) return
    if (action === 'escalated' && !confirm('Flag for escalation and release assignment?')) return
    if (['suspend','reinstate'].includes(action) && !confirm('Confirm this restriction change? A sign-in within five minutes is required.')) return
    const id = reset('Saving…')
    try {
      const data = await call('privacy', { action, id: item.id, version: item.version,
        ...(action === 'reviewed' ? { reply: reply.value } : {}) }, token)
      if (id !== generation) return
      if (data.status !== action) throw new Error()
      refresh('Status saved.')
    } catch (error) {
      if (id === generation && error.status === 403 && ['suspend','reinstate'].includes(action)) {
        return signOut('Sign in again before changing a restriction.')
      }
      failure(id, error)
    }
  }
  actions.append(back)
  if (item.assignment === 'mine') actions.append(button('Release assignment', () => record('release')))
  else actions.append(button('Assign to me for 30 minutes', () => record('claim')))
  if (item.assignment === 'mine') {
    if (item.topic === 'Suspend changes for account recovery' && !item.holdUsed && !item.suspendedUntil && Date.now() - item.created < 86400000)
      actions.append(button('Suspend changes for 24 hours', () => record('suspend')))
    if (item.suspendedUntil || item.topic === 'Account restriction')
      actions.append(button('Lift restriction as independent reviewer', () => record('reinstate')))
  }
  if (item.state === 'open') actions.append(button('Escalate', () => record('escalated')))
  actions.append(button('Mark reviewed', () => record('reviewed')))
  if (next) actions.append(button('Next request', next))
  if (nextPage) actions.append(button('Next batch', () => refresh('', nextPage)))
  card.append(actions)
  work.append(card)
  heading.tabIndex = -1
  heading.focus()
  timeout = setTimeout(closePrivateView, 300000)
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !login.hidden) login.reset()
  if (document.hidden && !$('#queue').hidden) {
    pending = []
    nextPage = null
    reset('Case hidden for privacy. Refresh to reopen.')
  }
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#queue').hidden) {
    pending = []
    reset('Case closed. Refresh to reopen.')
    $('#refresh').focus()
  }
})

function show(index, message = '') {
  const id = reset(message)
  const item = pending[index]
  if (!item) return reset(message + ' No pending requests.')
  const card = node('article')
  const school = type === 'school'
  card.append(node('p', 'Request ' + (index + 1) + ' of ' + pending.length),
    node('h1', school ? 'School check · ' + item.requestId.slice(0, 8) : item.displayName || 'Photo review'))
  timeout = setTimeout(closePrivateView, 300000)
  const actions = node('footer')
  const open = button(school ? 'Review details' : 'View photo', async () => {
    actions.remove()
    status.textContent = 'Loading…'
    try {
      const target = { uid: item.uid }
      if (school) target.requestId = item.requestId
      const result = await call(type, { ...target, action: school ? 'inspect' : 'photo' }, token)
      if (id !== generation) return
      const columns = node('div'), fields = node('div')
      columns.className = 'columns'
      if (school) {
        const info = node('div')
        info.append(node('h2', result.firstName + ' ' + result.lastName), node('p', result.email),
          node('p', 'Birthdate: ' + new Date(result.birthDate).toISOString().slice(0, 10)),
          node('p', 'Compare the screenshot with the student account and the authorized Skyward record. Do not download, copy, or share it.'))
        target.ticket = result.ticket
        if (result.screenshot && ['image/jpeg', 'image/png', 'image/webp'].includes(result.screenshotMime)) {
          const bytes = Uint8Array.from(atob(result.screenshot), char => char.charCodeAt(0))
          const image = new Image()
          image.alt = 'Private Skyward screenshot submitted for age and enrollment review'
          photo = URL.createObjectURL(new Blob([bytes], { type: result.screenshotMime }))
          image.src = photo
          image.className = 'evidence-image'
          await image.decode()
          if (id !== generation) return
          columns.append(image)
        } else {
          info.append(node('p', 'No screenshot was attached to this case. Close it and request a new submission.'))
        }
        columns.append(info)
      } else {
        const image = new Image()
        image.alt = 'Private verification submission'
        photo = URL.createObjectURL(result)
        image.src = photo
        await image.decode()
        if (id !== generation) return
        columns.append(image)
        fields.append(node('p', item.email), node('small', 'Expected code'), node('code', item.code))
      }
      status.textContent = ''
      columns.append(fields)
      card.append(columns)
      decision(fields, target, result.years, index)
      clearTimeout(timeout)
      timeout = setTimeout(closePrivateView, 300000)
    } catch (error) { failure(id, error) }
  })
  open.className = 'primary'
  actions.append(open)
  if (pending.length > 1) actions.append(button('Next request', () => show((index + 1) % pending.length)))
  card.append(actions)
  work.append(card)
  open.focus({ preventScroll: true })
}
function decision(fields, target, years, index) {
  const school = type === 'school'
  const checks = school ? {
    name: 'Full name matches screenshot and account', email: 'School email matches account', birthday: 'Date of birth confirms age 14–18',
    campus: 'Allen High School', active: 'Currently enrolled in Skyward', graduation: 'Graduation year matches',
  } : { code: 'Written code matches', face: 'Face matches authorized source' }
  const year = node('select')
  if (school) {
    year.setAttribute('aria-label', 'Graduation year')
    year.add(new Option('Select graduation year', ''))
    for (const value of years) year.add(new Option(value, value))
    fields.append(year)
  }
  const inputs = Object.values(checks).map(text => {
    const row = node('label', text)
    const box = node('input')
    box.type = 'checkbox'
    row.prepend(box)
    fields.append(row)
    return box
  })
  const actions = node('footer')
  const approve = button(school ? 'Confirm school check' : 'Approve photo', () => submit(true))
  approve.className = 'primary'
  approve.disabled = true
  fields.onchange = () => {
    approve.disabled = !inputs.every(box => box.checked) || (school && !year.value)
  }
  actions.append(approve, button(school ? 'Unable to confirm' : 'Reject photo', () => submit(false)),
    button('Back', () => show(index)))
  fields.append(actions)
  async function submit(ok) {
    if (ok && approve.disabled) return
    if (!confirm(ok ? 'Record approval for this request?' : 'Record that this request could not be verified?')) return
    const payload = school ? ok ? { action: 'approve', graduationYear: Number(year.value),
      confirmations: Object.keys(checks) } : { action: 'decline' } : { decision: ok ? 'approved' : 'rejected' }
    const id = reset('Saving decision…')
    try {
      const data = await call(type, { ...target, ...payload }, token)
      if (id !== generation) return
      if (data.status !== (school ? ok ? 'verified' : 'unconfirmed' : payload.decision)) throw new Error()
      refresh(preview ? 'Sample decision recorded.' : 'Decision saved.')
    } catch (error) { failure(id, error) }
  }
}
if (preview) {
  $('#mode').textContent = 'Preview · Fictional cases only'
  start()
} else signOut()
