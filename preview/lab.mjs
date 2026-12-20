import { enrollmentStatus } from './enrollment.mjs'

const baseline = {
  emailVerified: true, emailDomain: 'student.allenisd.org',
  ageVerified: true, ageYears: 16, campus: 'allen-high',
  currentStudent: true, suspended: false, reviewRequired: false,
  verifiedAt: 0, recheckAt: 90, graduationAt: 180
}
const scenarios = [
  ['All checks passed', {}],
  ['District email only', { ageVerified: false, currentStudent: false }],
  ['Different campus', { campus: 'other' }],
  ['Below minimum age', { ageYears: 13 }],
  ['Enrollment ended', { currentStudent: false }],
  ['Account flagged', { reviewRequired: true }]
]
const messages = {
  review: ['Ready for review', 'A moderator still needs to approve the profile before it can appear in discovery.'],
  hold: ['Account on hold', 'Resolve the flag before any profile review.'],
  age: ['Outside age range', 'Enrollment is limited to ages 14 through 18.'],
  campus: ['Different campus', 'Only Allen High students are eligible for this pilot.'],
  unverified: ['Verification needed', 'Confirm age and current enrollment at the pilot campus. An email alone is insufficient.'],
  expired: ['Recheck due', 'Pause access until the next enrollment check succeeds.'],
  graduated: ['Access ended', 'The graduation cutoff has been reached.']
}
const byId = id => document.getElementById(id)
let day = 0
let selected = 0

function render() {
  const record = { ...baseline, ...scenarios[selected][1] }
  const status = enrollmentStatus(record, day)
  byId('day').textContent = 'Day ' + day
  byId('decision').textContent = messages[status][0]
  byId('reason').textContent = messages[status][1]
  byId('advance').disabled = day === baseline.graduationAt
}

scenarios.forEach(([name], index) => {
  const input = document.createElement('input')
  input.type = 'radio'
  input.name = 'case'
  input.checked = index === selected
  input.addEventListener('change', () => {
    selected = index
    day = 0
    render()
  })
  const label = document.createElement('label')
  label.append(input, name)
  byId('cases').append(label)
})
byId('advance').onclick = () => {
  day = day === 0 ? baseline.recheckAt : baseline.graduationAt
  render()
}
byId('reset').onclick = () => {
  selected = 0
  day = 0
  document.querySelector('input').checked = true
  render()
}
render()
