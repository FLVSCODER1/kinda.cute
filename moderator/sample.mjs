export const preview = true
const cases = {
  resolved: [],
  privacy: [{ kind: 'privacy', topic: 'Data correction', uid: 'sample', created: Date.now(),
    state: 'open', id: 'sample', version: 'sample', assignment: 'available', events: [] }],
  photo: ['Alex', 'Jordan'].map((displayName, i) => ({
    displayName, uid: String(i), email: displayName.toLowerCase() + '@example.invalid', code: '12845' + i,
  })),
  school: [{ uid: '2', requestId: 'sample-1' }],
}
export async function call(queue, input) {
  if (!input) return { requests: cases[queue].slice() }
  if (queue === 'privacy') {
    if (input.action === 'maintenance') return { state: 'complete', mode: 'dry-run',
      started: Date.now() - 5000, finished: Date.now(), records: 3, fullBatch: false }
    if (input.action === 'authorize-export') return { status: 'authorized' }
    if (input.action === 'history') return { entries: [
      { actor: 'sample-reviewer', action: 'privacy-list', at: Date.now() },
    ] }
    if (input.action === 'resolved') return { requests: cases.resolved.slice() }
    const item = cases.privacy[0]
    item.events.push({ action: input.action, at: Date.now() })
    item.assignment = input.action === 'claim' ? 'mine' : 'available'
    if (['reviewed','escalated'].includes(input.action)) item.state = input.action
    if (input.action === 'reviewed') cases.resolved.push(cases.privacy.shift())
    return { status: input.action }
  }
  if (input.action === 'inspect') return {
    firstName: 'Taylor', lastName: 'Example', birthDate: Date.UTC(2009, 9, 21),
    email: 'taylor@example.invalid', years: ['2027', '2028'], ticket: 'sample',
  }
  if (input.action === 'photo') {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 440
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#f9e8e3'
    ctx.fillRect(0, 0, 440, 440)
    ctx.fillStyle = '#b97480'
    ctx.beginPath()
    ctx.arc(220, 145, 82, 0, 2 * Math.PI)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(220, 390, 147, Math.PI, 2 * Math.PI)
    ctx.fill()
    ctx.fillStyle = 'white'
    ctx.fillRect(100, 286, 240, 82)
    ctx.fillStyle = '#381d28'
    ctx.textAlign = 'center'
    ctx.font = 'bold 40px monospace'
    ctx.fillText(cases.photo.find(row => row.uid === input.uid).code, 220, 341)
    return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'))
  }
  cases[queue] = cases[queue].filter(row => row.uid !== input.uid)
  return { status: input.decision || (input.action === 'approve' ? 'verified' : 'unconfirmed') }
}
