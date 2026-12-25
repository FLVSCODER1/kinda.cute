const previewDeck = null
import { clean, key, suggestions } from './interests.mjs'
import { localPhoto, verificationPhotoInfo } from './photo.mjs'

const installButton = document.querySelector('#install')
const notice = document.querySelector('#notice')
let installPrompt
let noticeTimer

function toast(message) {
  notice.textContent = message
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    notice.textContent = ''
  }, 3500)
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  installPrompt = event
  installButton.hidden = false
})

window.addEventListener('appinstalled', () => {
  installPrompt = null
  installButton.hidden = true
  toast('kinda. added to your home screen')
})

installButton.addEventListener('click', async () => {
  if (!installPrompt) {
    toast('Choose “Install app” or “Add to home screen” in your browser menu.')
    return
  }
  const prompt = installPrompt
  installPrompt = null
  installButton.hidden = true
  try {
    await prompt.prompt()
    if ((await prompt.userChoice)?.outcome !== 'accepted') installButton.hidden = false
  } catch {
    installButton.hidden = false
    toast('Could not open the install prompt. Try your browser menu instead.')
  }
})

const accountForm = document.querySelector('#account-form')
const accountStatus = document.querySelector('#account-status')
const authDescription = document.querySelector('#auth-description')
const authSubmit = document.querySelector('#auth-submit')
const resendVerification = document.querySelector('#resend-verification')
const accountMode = document.querySelector('#account-mode')
const authPanel = accountForm?.closest('.welcome')
const setupPanel = document.querySelector('#setup-panel')
const setupEmail = document.querySelector('#setup-email')
const profileForm = document.querySelector('#profile-form')
const profileStatus = document.querySelector('#profile-status')
const photoInput = document.querySelector('#profile-photo')
const birthDateInput = document.querySelector('#profile-birth-date')
const birthDateField = document.querySelector('#birth-date-field')
const bioInput = document.querySelector('#profile-bio')
const discoverableInput = document.querySelector('#profile-discoverable')
const photoPreview = document.querySelector('#profile-photo-preview')
const photoStatus = document.querySelector('#photo-status')
const profileAge = document.querySelector('#account-age')
const profileSteps = [...document.querySelectorAll('.profile-step')]
const profileStepControls = document.querySelector('#profile-step-controls')
const profileBack = document.querySelector('#profile-back')
const profileNext = document.querySelector('#profile-next')
const profileSubmit = document.querySelector('#profile-submit')
const dailySevenPanel = document.querySelector('#daily-seven-panel')
const discovery = document.querySelector('#discovery')
const editorHost = document.querySelector('#editor-host')
let disposeEditor
const dailySevenStatus = document.querySelector('#daily-seven-status')
const dailySignOut = document.querySelector('#daily-sign-out')
const verificationStatus = document.querySelector('#verification-status')
const startVerification = document.querySelector('#start-verification')
const verificationCapture = document.querySelector('#verification-capture')
const verificationCode = document.querySelector('#verification-code')
const verificationPhoto = document.querySelector('#verification-photo')
const verificationDetails = document.querySelector('#verification-photo-details')
const verificationConsent = document.querySelector('#verification-consent')
const verificationCaptureStatus = document.querySelector('#verification-capture-status')
const submitVerification = document.querySelector('#submit-verification')
const cancelVerification = document.querySelector('#cancel-verification')
const interestInput = document.querySelector('#profile-interest')
const interestHelp = document.querySelector('#interest-help')
const interestCount = document.querySelector('#interest-count')
const selectedInterestsRoot = document.querySelector('#selected-interests')
const interestOptions = document.querySelector('#interest-options')
const addInterestButton = document.querySelector('#add-interest')
const moreInterestsButton = document.querySelector('#more-interests')
const signOut = document.querySelector('#sign-out')
let authMode = 'signin'
let idToken = ''
let sessionVersion = 0
let privacyBusy = false
const privacyPanel = document.querySelector('#privacy-panel')
const helpKind = document.querySelector('#help-kind')
const helpTopic = document.querySelector('#help-topic')
const urgentNotice = document.querySelector('#help-urgent')
const requestTopics = {
  safety: ['Harassment', 'Impersonation', 'Threat or immediate danger', 'Unwanted contact', 'Other safety concern'],
  appeal: ['Photo decision', 'Enrollment decision', 'Account restriction'],
  privacy: ['Exposed information', 'Data correction', 'Stored evidence', 'Other privacy concern'],
  support: ['Account access', 'Suspend changes for account recovery', 'Technical issue', 'Other support'],
}
function resetTopic() {
  urgentNotice.hidden = true
  helpTopic.replaceChildren(...requestTopics[helpKind.value].map(label => new Option(label, label)))
}
helpKind.onchange = resetTopic
helpTopic.onchange = () => { urgentNotice.hidden = helpTopic.value !== 'Threat or immediate danger' }
resetTopic()
const helpStatus = document.querySelector('#help-status')
const helpList = document.querySelector('#help-list')
const alerts = document.querySelector('#alert-settings')
const alertKeys = ['matches', 'messages', 'checkins']
const alertField = key => alerts.elements[key === 'matches' ? 'alertMatches' : key]
const clockText = minutes => [Math.floor(minutes / 60), minutes % 60]
  .map(n => String(n).padStart(2, '0')).join(':')
alerts.onsubmit = event => {
  event.preventDefault()
  const fields = alerts.elements
  const minutes = key => fields[key].valueAsNumber / 60000
  void privacyRequest({ preferences: {
    globalPrivacy: fields.globalPrivacy.checked, muteAll: fields.muteAll.checked,
    categories: Object.fromEntries(alertKeys.map(key => [key, alertField(key).checked])),
    quietHours: { start: minutes('start'), end: minutes('end') },
  } })
}
const eraseForm = document.querySelector('#erase-form')
const eraseConfirm = document.querySelector('#erase-confirm')
const eraseButton = document.querySelector('#erase-account')
function resetErase() {
  eraseForm.reset()
  eraseButton.disabled = true
}
eraseConfirm.oninput = () => { eraseButton.disabled = privacyBusy || eraseConfirm.value !== 'DELETE' }
eraseForm.onsubmit = event => {
  event.preventDefault()
  if (privacyBusy || !eraseForm.closest('details').open || document.hidden ||
      !eraseForm.getClientRects().length || eraseConfirm.value !== 'DELETE') return
  resetErase()
  if (confirm('Permanently erase this account and its primary data? You cannot undo this.')) {
    void privacyRequest({ action: 'erase' })
  }
}
document.querySelector('#export-account').onclick = () => {
  if (confirm('Save a private copy of your profile and photos on this device?')) void privacyRequest({ action: 'export' })
}
document.querySelector('#revoke-sessions').onclick = () => {
  if (confirm('Sign out on all devices, including this one?')) void privacyRequest({ action: 'signout-all' })
}
const verificationSection = document.querySelector('#verification-settings')
function reflectPause(until) {
  const active = Number.isSafeInteger(until) && until > Date.now()
  document.querySelector('#pause-status').textContent = active
    ? 'Paused until ' + new Date(until).toLocaleString() : ''
  document.querySelector('#pause-changes').hidden = active
  document.querySelector('#resume-changes').hidden = !active
}
for (const action of ['pause-changes', 'resume-changes']) {
  document.getElementById(action).onclick = () => {
    if (confirm(document.getElementById(action).textContent + '?')) void privacyRequest({ action })
  }
}
const deletionStatus = document.querySelector('#deletion-status')
const deletionButton = document.querySelector('#request-deletion')
for (const section of privacyPanel.querySelectorAll('details')) {
  // Native toggle events are queued. Clear typed consent before the new
  // section receives focus, including keyboard activation of a summary.
  section.querySelector('summary').addEventListener('click', () => {
    resetErase()
    helpStatus.textContent = ''
  })
  section.addEventListener('toggle', () => {
    if (section.id === 'deletion-settings' && !section.open) resetErase()
    if (!section.open || !idToken) return
    if (section.id === 'display-settings') return
    section.querySelector('.setting-content').append(helpStatus)
    if (!privacyBusy) helpStatus.textContent = ''
    if (section === verificationSection) refreshReview()
    else if (section.id !== 'notifications-settings' || alerts.hidden) void privacyRequest()
  })
}
let storedPhoto = ''
let selectedPhoto = ''
let selectedInterests = []
let interestOffset = 0
let photoProcessing = false
let photoController = null
let profileMode = 'setup'
let profileStep = 0
let currentProfile = null
let verificationChallenge = null
const MAX_PROFILE_PHOTO_LENGTH = 700 * 1024

const privacyNotice = document.querySelector('#privacy-notice')
const acknowledgement = document.querySelector('#privacy-ack')
for (const opener of document.querySelectorAll('[data-privacy]')) {
  opener.onclick = () => {
    privacyNotice.showModal()
    privacyNotice.scrollTop = 0
  }
}
document.querySelector('#close-notice').onclick = () => privacyNotice.close()
const offlineBanner = document.querySelector('#offline-banner')
function updateConnection() {
  offlineBanner.hidden = navigator.onLine
  if (!navigator.onLine) resetErase()
}
window.addEventListener('online', updateConnection)
window.addEventListener('offline', updateConnection)
updateConnection()
const recover = document.querySelector('#recover-password')
const passwordToggle = document.querySelector('#toggle-password')
function maskPassword(mask = true) {
  accountForm.elements.password.type = mask ? 'password' : 'text'
  passwordToggle.textContent = mask ? 'Show' : 'Hide'
  passwordToggle.setAttribute('aria-label', mask ? 'Show password' : 'Hide password')
}
passwordToggle.onclick = () => maskPassword(accountForm.elements.password.type !== 'password')
document.addEventListener('visibilitychange', () => { if (document.hidden) maskPassword() })
const schoolEmail = accountForm.elements.email
const emailGuidance = document.querySelector('#email-guidance')
const capsWarning = document.querySelector('#caps-warning')
function resetEmailHint() {
  schoolEmail.removeAttribute('aria-invalid')
  emailGuidance.hidden = true
  emailGuidance.textContent = ''
}
function validateSchoolEmail() {
  if (!schoolEmail.reportValidity()) return false
  if (/^[^@\s]+@student\.allenisd\.org$/i.test(schoolEmail.value.trim())) return true
  emailGuidance.textContent = 'Use your school address ending in @student.allenisd.org.'
  emailGuidance.hidden = false
  schoolEmail.setAttribute('aria-invalid', 'true')
  schoolEmail.focus()
  return false
}
schoolEmail.addEventListener('input', resetEmailHint)
for (const event of ['keydown','keyup']) {
  accountForm.elements.password.addEventListener(event, e => {
    capsWarning.hidden = !e.getModifierState('CapsLock')
  })
}
accountForm.elements.password.addEventListener('blur', () => { capsWarning.hidden = true })
function lockAccountForm(busy) {
  accountForm.setAttribute('aria-busy', String(busy))
  for (const control of [authSubmit, accountMode, recover, resendVerification, passwordToggle,
    accountForm.elements.email, accountForm.elements.password, acknowledgement]) control.disabled = busy
}
recover.onclick = async () => {
  const field = accountForm.elements.email
  if (!navigator.onLine) {
    accountStatus.textContent = 'Reconnect before requesting a password reset.'
    return
  }
  if (!validateSchoolEmail() || !confirm('Request a password reset email for ' + field.value.trim() + '?')) return
  const epoch = sessionVersion
  const email = field.value.trim()
  lockAccountForm(true)
  maskPassword()
  resendVerification.hidden = true
  accountForm.elements.password.value = ''
  accountStatus.textContent = 'Requesting a password reset…'
  try {
    const response = await fetch('/api/session', {
      method: 'POST', cache: 'no-store', redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ action: 'recover', email }),
    })
    if (epoch !== sessionVersion || idToken || authMode !== 'signin') return
    accountStatus.textContent = response.ok
      ? 'If your school email is registered, check your inbox and spam folder for a reset link.'
      : response.status === 429 ? 'Too many requests. Wait before requesting another link.'
        : response.status === 400 ? 'Enter your student.allenisd.org email.' : 'Recovery unavailable. Try later.'
  } catch {
    if (epoch === sessionVersion && !idToken) {
      accountStatus.textContent = 'Could not confirm delivery. Check your inbox and spam folder before retrying.'
    }
  } finally {
    if (epoch === sessionVersion) lockAccountForm(false)
  }
}

function setAuthMode(mode) {
  resetEmailHint()
  capsWarning.hidden = true
  maskPassword()
  recover.hidden = mode !== 'signin'
  authMode = mode
  const signingUp = mode === 'signup'
  document.querySelector('#signup-notice').hidden = !signingUp
  acknowledgement.required = signingUp
  acknowledgement.checked = false
  authDescription.textContent = signingUp
    ? 'Create an account with your verified Allen ISD student email.'
    : 'Sign in with your verified student account.'
  authSubmit.textContent = signingUp ? 'Create account' : 'Sign in'
  accountMode.textContent = signingUp
    ? 'Already have an account? Sign in'
    : 'New here? Create an account'
  accountForm.elements.password.autocomplete = signingUp ? 'new-password' : 'current-password'
  document.title = `kinda. · ${signingUp ? 'Create account' : 'Sign in'}`
}

const idleChoice = document.querySelector('#idle-minutes')
const idleDialog = document.querySelector('#idle-warning')
const idleKey = 'kinda.idle.minutes'
const validMinutes = value => ['5','15','30'].includes(value)
let idleDeadline = 0
let idleTimer
let sessionChannel
try {
  const stored = localStorage.getItem(idleKey)
  if (validMinutes(stored)) idleChoice.value = stored
} catch { /* Device settings can be blocked. */ }
try {
  sessionChannel = new BroadcastChannel('kinda-session-end')
  sessionChannel.onmessage = event => {
    if (event.data === 'end' && idToken) clearSession('Signed out from another tab.')
  }
} catch { /* Other tabs will still be denied by revoked credentials. */ }
function checkIdle() {
  clearTimeout(idleTimer)
  if (!idToken || !idleDeadline) return
  const left = idleDeadline - Date.now()
  if (left <= 0) return clearSession('Signed out after inactivity.')
  if (left <= 60000) {
    if (!idleDialog.open && !document.hidden) idleDialog.showModal()
    idleTimer = setTimeout(checkIdle, left)
  } else {
    idleTimer = setTimeout(checkIdle, left - 60000)
  }
}
function updateActivity() {
  if (!idToken || document.hidden || idleDialog.open) return
  if (idleDeadline && Date.now() >= idleDeadline) return checkIdle()
  idleDeadline = Date.now() + Number(idleChoice.value) * 60000
  checkIdle()
}
idleChoice.onchange = () => {
  if (!validMinutes(idleChoice.value)) idleChoice.value = '15'
  const status = document.querySelector('#idle-status')
  try {
    localStorage.setItem(idleKey, idleChoice.value)
    status.textContent = 'Timeout saved on this device. Sign-out clears unsaved changes.'
  } catch {
    status.textContent = 'Storage is blocked. Timeout changed for this tab only.'
  }
  updateActivity()
}
for (const event of ['keydown', 'pointerdown', 'input', 'wheel']) {
  document.addEventListener(event, updateActivity, { passive: true, capture: true })
}
document.addEventListener('visibilitychange', checkIdle)
document.querySelector('#stay-active').onclick = () => {
  idleDialog.close()
  updateActivity()
}
idleDialog.oncancel = event => {
  event.preventDefault()
  clearSession('Signed out.')
}
document.querySelector('#exit-now').onclick = () => clearSession('Signed out.')

function clearSession(message = '') {
  resetVerificationPhoto()
  photoController?.abort()
  photoController = null
  photoProcessing = false
  if (idToken && navigator.onLine) {
    void fetch('/api/privacy', { method: 'POST', keepalive: true, redirect: 'error', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'end-current' }) }).catch(() => {})
  }
  for (const id of ['app-sessions','admin-updates','notice-history']) document.getElementById(id).replaceChildren()
  document.querySelector('#admin-updates').hidden = true
  idToken = ''
  clearTimeout(idleTimer)
  idleDeadline = 0
  if (idleDialog.open) idleDialog.close()
  if (privacyNotice.open) privacyNotice.close()
  sessionVersion++
  privacyBusy = false
  enrollmentBusy = false
  verificationBusy = false
  alerts.hidden = true
  alerts.reset()
  privacyPanel.hidden = true
  reflectPause(null)
  deletionStatus.textContent = ''
  deletionButton.hidden = false
  for (const section of privacyPanel.querySelectorAll('details')) section.open = false
  helpKind.selectedIndex = 0
  resetTopic()
  helpStatus.textContent = ''
  helpList.replaceChildren()
  for (const button of privacyPanel.querySelectorAll('button')) button.disabled = false
  resetErase()
  for (const field of [profileAge, setupEmail, verificationCode, profileStatus, dailySevenStatus]) field.textContent = ''
  document.querySelector('#profile-loading').hidden = true
  startVerification.disabled = submitVerification.disabled = profileSubmit.disabled = false
  storedPhoto = ''
  selectedPhoto = ''
  selectedInterests = []
  currentProfile = null
  disposeEditor?.()
  disposeEditor = null
  editorHost.shadowRoot?.replaceChildren()
  discovery.shadowRoot?.replaceChildren()
  activeMatch = null
  matchesList.replaceChildren()
  chatMessages.replaceChildren()
  chatPanel.hidden = true
  matchesStatus.textContent = ''
  reportForm.reset()
  reportForm.hidden = true
  verificationStatus.textContent = ''
  reviewVersion++
  enrollmentVersion++
  enrollmentScreenshot.value = ''
  enrollmentConsent.checked = false
  enrollmentUpload.hidden = true
  updateEnrollmentSubmit()
  document.querySelector('#enrollment-status').textContent = ''
  verificationChallenge = null
  profileMode = 'setup'
  profileStep = 0
  setupPanel.hidden = true
  dailySevenPanel.hidden = true
  verificationCapture.hidden = true
  authPanel.hidden = false
  profileForm.reset()
  accountForm.reset()
  lockAccountForm(false)
  maskPassword()
  photoStatus.textContent = ''
  interestHelp.textContent = 'Choose up to 12 interests from suggestions or add your own.'
  renderProfilePhoto('')
  renderInterests()
  profileAge.hidden = true
  birthDateField.hidden = false
  birthDateInput.disabled = false
  birthDateInput.required = true
  accountStatus.textContent = message
  setAuthMode('signin')
}

function renderProfilePhoto(photo) {
  photoPreview.replaceChildren()
  if (!photo) {
    const empty = document.createElement('span')
    empty.textContent = 'Choose a photo to preview it here.'
    photoPreview.append(empty)
    return
  }
  const image = new Image()
  image.alt = 'Your profile photo'
  image.src = photo
  photoPreview.append(image)
}

function renderInterests() {
  interestCount.textContent = `${selectedInterests.length} / 12 selected`
  selectedInterestsRoot.replaceChildren(...selectedInterests.map((interest, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'interest-chip'
    button.textContent = interest
    button.setAttribute('aria-label', `Remove ${interest}`)
    button.addEventListener('click', () => {
      selectedInterests.splice(index, 1)
      renderInterests()
    })
    return button
  }))

  const choices = suggestions.filter(
    interest => !selectedInterests.some(selected => key(selected) === key(interest)),
  )
  const start = choices.length ? interestOffset % choices.length : 0
  const visible = choices.slice(start).concat(choices.slice(0, start)).slice(0, 8)
  interestOptions.replaceChildren(...visible.map(interest => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'interest-option'
    button.textContent = `+ ${interest}`
    button.addEventListener('click', () => addInterest(interest))
    return button
  }))
}

function addInterest(value) {
  const interest = clean(value)
  if (!interest) {
    interestHelp.textContent = 'Use an interest name without links or contact details.'
    return
  }
  if (selectedInterests.some(selected => key(selected) === key(interest))) {
    interestHelp.textContent = 'That interest is already selected.'
    return
  }
  if (selectedInterests.length >= 12) {
    interestHelp.textContent = 'Remove an interest before adding another.'
    return
  }
  selectedInterests.push(interest)
  interestInput.value = ''
  interestHelp.textContent = 'Choose up to 12 interests from suggestions or add your own.'
  renderInterests()
}

function showProfileStep(index) {
  profileStep = index
  for (const step of profileSteps) step.hidden = Number(step.dataset.step) !== index
  profileBack.hidden = index === 0
  profileNext.hidden = index === profileSteps.length - 1
  profileSubmit.hidden = index !== profileSteps.length - 1
}

function showProfileForm(mode, profile = null) {
  document.querySelector('#setup-settings').append(privacyPanel)
  verificationSection.hidden = true
  document.querySelector('#cancel-edit').hidden = mode !== 'edit'
  profileMode = mode
  currentProfile = profile
  authPanel.hidden = true
  dailySevenPanel.hidden = true
  setupPanel.hidden = false
  profileForm.reset()
  profileForm.elements.displayName.value = profile?.displayName ?? ''
  profileForm.elements.lastName.value = profile?.lastName ?? ''
  bioInput.value = profile?.bio ?? ''
  discoverableInput.checked = profile?.discoverable === true
  storedPhoto = profile?.photo ?? ''
  selectedPhoto = ''
  photoInput.value = ''
  renderProfilePhoto(storedPhoto)
  renderInterests()
  photoStatus.textContent = storedPhoto ? 'Saved profile photo loaded.' : 'Choose at least one photo.'
  profileAge.hidden = mode !== 'edit'
  if (mode === 'edit') {
    profileAge.textContent = Number.isInteger(profile?.age)
      ? `Age ${profile.age}, calculated from your initial setup date of birth (self-reported).`
      : 'Date of birth is saved from initial setup.'
    birthDateField.hidden = true
    birthDateInput.disabled = true
    birthDateInput.required = false
    for (const step of profileSteps) step.hidden = false
    profileStepControls.hidden = true
    profileSubmit.hidden = false
    profileSubmit.textContent = 'Save changes'
    document.querySelector('#setup-title').innerHTML = 'Edit your<br /><span>profile.</span>'
    profileStatus.textContent = 'Changes are saved to your private account profile.'
  } else {
    birthDateField.hidden = false
    birthDateInput.disabled = false
    birthDateInput.required = true
    const today = new Date()
    birthDateInput.max = [
      today.getUTCFullYear(),
      String(today.getUTCMonth() + 1).padStart(2, '0'),
      String(today.getUTCDate()).padStart(2, '0'),
    ].join('-')
    profileStepControls.hidden = false
    profileSubmit.textContent = 'Complete setup'
    document.querySelector('#setup-title').innerHTML = 'Set up your<br /><span>profile.</span>'
    profileStatus.textContent = 'A few short steps, then you can open Daily Seven.'
    showProfileStep(0)
  }
  document.title = `kinda. · ${mode === 'edit' ? 'Edit profile' : 'Set up profile'}`
}

async function saveCard(payload) {
  const session = idToken
  const response = await fetch('/api/profile', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await response.json().catch(() => ({}))
  if (session !== idToken) return
  if (response.status === 401) return clearSession('Your sign-in expired. Please sign in again.')
  if (!response.ok || !data.profile) throw Error(data.error || 'Could not save changes.')
  currentProfile = data.profile
  storedPhoto = currentProfile.photo
}

let reviewVersion = 0
async function loadVerificationStatus() {
  const version = ++reviewVersion
  startVerification.hidden = true
  verificationStatus.textContent = 'Checking identity-review status...'
  try {
    const response = await fetch('/api/verification', {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    })
    const body = await response.json().catch(() => ({}))
    if (version !== reviewVersion) return
    if (response.status === 401) {
      clearSession('Your sign-in expired. Please sign in again.')
      return
    }
    if (!response.ok) {
      verificationStatus.textContent = body.error || 'Could not load identity-review status.'
      return
    }
    const status = body.verification?.status
    if (status === 'pending') {
      verificationStatus.textContent = 'Your private photo is awaiting manual review.'
    } else if (status === 'approved') {
      verificationStatus.textContent = 'Identity review approved. This does not by itself verify age or enrollment.'
    } else if (!currentProfile?.lastName) {
      verificationStatus.textContent = 'Choose Edit profile and add your last name before requesting identity review.'
    } else if (status === 'rejected') {
      verificationStatus.textContent = 'The reviewer could not confirm the match. You may request another review.'
      startVerification.hidden = false
    } else {
      verificationStatus.textContent = 'Identity review is optional. Your profile remains private.'
      startVerification.hidden = false
    }
  } catch {
    if (version === reviewVersion) verificationStatus.textContent = 'Could not reach identity review.'
  }
}

async function beginVerification() {
  const epoch = sessionVersion
  const version = ++reviewVersion
  startVerification.disabled = true
  verificationStatus.textContent = 'Preparing a one-time capture challenge...'
  try {
    const response = await fetch('/api/verification-challenge', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: '{}',
      cache: 'no-store',
    })
    const body = await response.json().catch(() => ({}))
    if (epoch !== sessionVersion || version !== reviewVersion) return
    if (response.status === 401) {
      clearSession('Your sign-in expired. Please sign in again.')
      return
    }
    if (!response.ok) {
      verificationStatus.textContent = body.error || 'Could not start identity review.'
      return
    }
    verificationChallenge = body
    verificationCode.textContent = body.code
    resetVerificationPhoto()
    verificationCaptureStatus.textContent = 'The challenge expires in 10 minutes.'
    verificationCapture.hidden = false
    verificationStatus.textContent = ''
  } catch {
    if (epoch !== sessionVersion) return
    verificationStatus.textContent = 'Could not reach identity review.'
  } finally {
    if (epoch === sessionVersion) startVerification.disabled = false
  }
}

function resetVerificationPhoto() {
  verificationPhoto.value = ''
  verificationConsent.checked = false
  verificationDetails.textContent = ''
  verificationCaptureStatus.textContent = ''
}

verificationPhoto.addEventListener('change', () => {
  const { details, error } = verificationPhotoInfo(verificationPhoto.files?.[0])
  verificationDetails.textContent = details
  verificationCaptureStatus.textContent = error || 'The code expires 10 minutes after it was issued.'
})

function jpegDataUrl(file) {
  return file.arrayBuffer().catch(() => {
    throw new Error('Could not read this photo. Select it again or retake it.')
  }).then(buffer => {
    const bytes = new Uint8Array(buffer)
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
        bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
      throw new Error('That file is not a valid JPEG.')
    }
    let binary = ''
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    }
    return `data:image/jpeg;base64,${btoa(binary)}`
  })
}

let verificationBusy = false
async function submitVerificationRequest() {
  const epoch = sessionVersion
  if (!verificationChallenge?.challengeId || !verificationConsent.checked) {
    verificationCaptureStatus.textContent = 'Accept the notice and request a challenge before submitting.'
    return
  }
  const [file] = verificationPhoto.files ?? []
  const { details, error } = verificationPhotoInfo(file)
  verificationDetails.textContent = details
  if (error) {
    verificationCaptureStatus.textContent = error
    return
  }

  verificationBusy = true
  submitVerification.disabled = true
  verificationCaptureStatus.textContent = 'Submitting your private photo...'
  try {
    const challenge = verificationChallenge
    const photo = await jpegDataUrl(file)
    if (epoch !== sessionVersion || challenge !== verificationChallenge ||
        !verificationConsent.checked || verificationPhoto.files?.[0] !== file) return
    const response = await fetch('/api/verification', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ challengeId: verificationChallenge.challengeId, photo }),
      cache: 'no-store',
    })
    const body = await response.json().catch(() => ({}))
    if (epoch !== sessionVersion || challenge !== verificationChallenge) return
    if (response.status === 401) {
      clearSession('Your sign-in expired. Please sign in again.')
      return
    }
    if (!response.ok) {
      verificationCaptureStatus.textContent = body.error || 'Could not submit the photo.'
      return
    }
    verificationChallenge = null
    resetVerificationPhoto()
    verificationCapture.hidden = true
    verificationStatus.textContent = 'Your original photo is private and will be deleted after a manual decision.'
    await loadVerificationStatus()
  } catch (error) {
    if (epoch !== sessionVersion) return
    verificationCaptureStatus.textContent = error.message || 'Could not prepare the photo.'
  } finally {
    if (epoch === sessionVersion) {
      verificationBusy = false
      submitVerification.disabled = false
    }
  }
}

let enrollmentBusy = false
let enrollmentVersion = 0
const enrollmentUpload = document.querySelector('#enrollment-upload')
const enrollmentScreenshot = document.querySelector('#enrollment-screenshot')
const enrollmentConsent = document.querySelector('#enrollment-consent')
const enrollmentSubmit = document.querySelector('#request-enrollment')
function updateEnrollmentSubmit() {
  enrollmentSubmit.hidden = !enrollmentScreenshot.files?.[0] || !enrollmentConsent.checked
}
enrollmentScreenshot.addEventListener('change', updateEnrollmentSubmit)
enrollmentConsent.addEventListener('change', updateEnrollmentSubmit)
async function schoolCheck(action = null) {
  if (enrollmentBusy) return
  enrollmentBusy = Boolean(action)
  const version = ++enrollmentVersion
  const output = document.querySelector('#enrollment-status')
  enrollmentUpload.hidden = true
  enrollmentSubmit.disabled = true
  output.textContent = 'Checking verification status…'
  try {
    let payload = action
    if (action?.action === 'request') {
      const file = enrollmentScreenshot.files?.[0]
      if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 1_500_000) {
        output.textContent = 'Choose a JPEG, PNG or WebP screenshot no larger than 1.5 MB.'
        enrollmentUpload.hidden = false
        updateEnrollmentSubmit()
        return
      }
      if (!enrollmentConsent.checked) {
        output.textContent = 'Please confirm that you agree to submit the screenshot for review.'
        enrollmentUpload.hidden = false
        updateEnrollmentSubmit()
        return
      }
      output.textContent = 'Preparing your private submission…'
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('Could not read screenshot.'))
        reader.readAsDataURL(file)
      })
      if (version !== enrollmentVersion || !enrollmentConsent.checked || enrollmentScreenshot.files?.[0] !== file) return
      payload = { action: 'request', screenshot: { mime: file.type, data: String(dataUrl).split(',')[1] } }
    }
    const response = await fetch('/api/enrollment', {
      method: payload ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
      cache: 'no-store',
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    })
    const data = await response.json()
    if (version !== enrollmentVersion) return
    if (response.status === 401) return clearSession('Please sign in again.')
    if (!response.ok) {
      if (response.status === 423) {
        output.textContent = 'Uploads are paused. Open Account security to manage the pause.'
        return
      }
      output.textContent = data.status === 'unavailable'
        ? 'School verification is not configured yet. Please contact the school team.'
        : 'Could not submit or check your request. Confirm your identity review is approved and try again.'
      return
    }
    const labels = {
      identity_required: 'Complete the existing photo identity review first. It is separate from age and enrollment verification.',
      available: 'Your identity review is approved. Upload a current Skyward screenshot for the school staff to review.',
      pending: 'Your screenshot was submitted privately. An authorized school reviewer will check your age and current enrollment.',
      unconfirmed: 'The reviewer could not confirm the information. You can submit a new screenshot after the 24-hour review cooldown.',
      cooldown: 'A new submission is available 24 hours after the last decision.',
      verified: 'Age and current enrollment were approved by a school reviewer. This does not by itself enable discovery or interaction.',
    }
    output.textContent = labels[data.status] || 'School verification status unavailable.'
    enrollmentUpload.hidden = !['available', 'unconfirmed'].includes(data.status)
    enrollmentSubmit.hidden = true
    enrollmentSubmit.disabled = false
    if (data.status === 'pending' || data.status === 'verified') {
      enrollmentScreenshot.value = ''
      enrollmentConsent.checked = false
    }
    updateEnrollmentSubmit()
  } catch {
    if (version === enrollmentVersion) {
      output.textContent = action ? 'Unable to confirm submission. Refresh status before trying again.'
        : 'Unable to check school verification. Refresh status to try again.'
      enrollmentUpload.hidden = true
      updateEnrollmentSubmit()
    }
  } finally {
    if (version === enrollmentVersion) {
      enrollmentBusy = false
      enrollmentSubmit.disabled = false
    }
  }
}
enrollmentSubmit.addEventListener('click', () => schoolCheck({ action: 'request' }))

const views = document.querySelectorAll('.home-nav button')
const settingsView = document.querySelector('#settings-view')
function refreshReview() {
  if (idToken && !dailySevenPanel.hidden && !settingsView.hidden && verificationSection.open &&
      verificationCapture.hidden && !startVerification.disabled) {
    void loadVerificationStatus()
    void schoolCheck()
  }
}

function selectView(view) {
  if (view !== 'settings') {
    resetErase()
    for (const section of privacyPanel.querySelectorAll('details')) section.open = false
  }
  if (view === 'settings') void privacyRequest()
  if (view === 'matches') void loadMatches()
  dailySevenPanel.dataset.view = view
  document.querySelector('#daily-seven-title').hidden = view !== 'settings'
  for (const button of views) {
    const selected = button.dataset.view === view
    button.setAttribute('aria-pressed', String(selected))
    document.getElementById(button.dataset.view + '-view').hidden = !selected
    if (selected) {
      document.querySelector('#daily-seven-title').textContent = button.textContent
      document.title = 'kinda. · ' + button.textContent
    }
  }
  refreshReview()
}

for (const button of views) button.addEventListener('click', () => selectView(button.dataset.view))
document.querySelector('#refresh-review').addEventListener('click', refreshReview)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) resetErase()
  else refreshReview()
})
document.querySelector('#cancel-edit').addEventListener('click', () => {
  if (!idToken || profileSubmit.disabled) return
  photoController?.abort()
  void showDailySeven(currentProfile, 'me')
})
async function recordInteraction(targetUid, action) {
  const session = idToken
  if (!session) throw new Error('Sign in to continue.')
  if (!navigator.onLine) throw new Error('Reconnect and try again.')
  const response = await fetch('/api/interactions', {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + session,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ targetUid, action }),
  })
  const data = await response.json().catch(() => ({}))
  if (session !== idToken) return null
  if (response.status === 401) {
    clearSession('Your sign-in expired. Please sign in again.')
    throw new Error('Your sign-in expired.')
  }
  if (!response.ok) {
    throw new Error(data.error || 'Could not save your choice.')
  }
  if (data.matched) toast('It’s a match!')
  return data
}
const matchesStatus = document.querySelector('#matches-status')
const matchesList = document.querySelector('#matches-list')
const chatPanel = document.querySelector('#chat-panel')
const chatTitle = document.querySelector('#chat-title')
const chatMessages = document.querySelector('#chat-messages')
const chatForm = document.querySelector('#chat-form')
const chatInput = document.querySelector('#chat-input')
const chatSend = document.querySelector('#chat-send')
const chatMute = document.querySelector('#chat-mute')
const chatArchive = document.querySelector('#chat-archive')
const chatUnmatch = document.querySelector('#chat-unmatch')
let activeMatch = null
let matchesVersion = 0

function renderMessages(messages = []) {
  chatMessages.replaceChildren()
  if (!messages.length) {
    const empty = document.createElement('p')
    empty.className = 'field-status'
    empty.textContent = 'No messages yet. Say hello!'
    chatMessages.append(empty)
    return
  }
  for (const msg of messages) {
    const item = document.createElement('p')
    item.textContent = msg.text || ''
    item.className = 'review-request'
    chatMessages.append(item)
  }
}

async function openConversation(match) {
  const session = idToken
  const version = ++matchesVersion
  activeMatch = match
  matchesList.hidden = true
  chatPanel.hidden = false
  reportForm.reset()
  reportForm.hidden = true
  chatTitle.textContent = match.displayName || match.partnerName || 'Match'
  chatMute.textContent = match.muted ? 'Unmute' : 'Mute'
  chatArchive.textContent = match.archived ? 'Unarchive' : 'Archive'
  chatMessages.replaceChildren()
  matchesStatus.textContent = 'Loading messages…'
  try {
    const response = await fetch(`/api/messages?matchId=${encodeURIComponent(match.matchId)}`, {
      headers: { Authorization: `Bearer ${session}` },
      cache: 'no-store',
    })
    const data = await response.json().catch(() => ({}))
    if (session !== idToken || version !== matchesVersion) return
    if (response.status === 401) return clearSession('Your sign-in expired. Please sign in again.')
    if (!response.ok) {
      matchesStatus.textContent = data.error || 'Could not load messages.'
      return
    }
    matchesStatus.textContent = ''
    renderMessages(Array.isArray(data.messages) ? data.messages : [])
  } catch {
    if (session === idToken && version === matchesVersion) {
      matchesStatus.textContent = 'Could not reach messaging right now.'
    }
  }
}

async function loadMatches() {
  const session = idToken
  if (!session) return
  const version = ++matchesVersion
  activeMatch = null
  chatPanel.hidden = true
  matchesList.hidden = false
  matchesList.replaceChildren()
  matchesStatus.textContent = 'Loading matches…'
  try {
    const response = await fetch('/api/interactions', {
      headers: { Authorization: `Bearer ${session}` },
      cache: 'no-store',
    })
    const data = await response.json().catch(() => ({}))
    if (session !== idToken || version !== matchesVersion) return
    if (response.status === 401) return clearSession('Your sign-in expired. Please sign in again.')
    if (!response.ok) {
      matchesStatus.textContent = data.error || 'Could not load matches.'
      return
    }
    const matches = Array.isArray(data.matches) ? data.matches : []
    if (!matches.length) {
      matchesStatus.textContent = 'No matches yet. Open Discover to browse your Daily Seven.'
      return
    }
    matchesStatus.textContent = ''
    for (const match of matches) {
      const card = document.createElement('div')
      card.className = 'review-request'
      const title = document.createElement('h2')
      title.textContent = match.displayName || match.partnerName || 'Match'
      const openBtn = document.createElement('button')
      openBtn.type = 'button'
      openBtn.textContent = match.archived ? 'Open archived chat' : 'Open chat'
      openBtn.addEventListener('click', () => void openConversation(match))
      card.append(title, openBtn)
      matchesList.append(card)
    }
  } catch {
    if (session === idToken && version === matchesVersion) {
      matchesStatus.textContent = 'Could not reach matches right now.'
    }
  }
}

async function updateConversation(action) {
  const session = idToken
  const match = activeMatch
  if (!session || !match) return
  if (action === 'unmatch' && !confirm('Unmatch this person? This ends the conversation.')) return
  matchesStatus.textContent = 'Updating…'
  try {
    const response = await fetch('/api/conversations', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${session}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: match.matchId, action }),
    })
    const data = await response.json().catch(() => ({}))
    if (session !== idToken) return
    if (response.status === 401) return clearSession('Your sign-in expired. Please sign in again.')
    if (!response.ok) {
      matchesStatus.textContent = data.error || 'Could not update conversation.'
      return
    }
    if (action === 'unmatch') {
      toast('Unmatched.')
      void loadMatches()
      return
    }
    if (action === 'mute' || action === 'unmute') {
      match.muted = action === 'mute'
      chatMute.textContent = match.muted ? 'Unmute' : 'Mute'
    }
    if (action === 'archive' || action === 'unarchive') {
      match.archived = action === 'archive'
      chatArchive.textContent = match.archived ? 'Unarchive' : 'Archive'
    }
    matchesStatus.textContent = 'Updated.'
  } catch {
    if (session === idToken) matchesStatus.textContent = 'Could not update conversation right now.'
  }
}

document.querySelector('#chat-back').addEventListener('click', () => void loadMatches())
chatMute.addEventListener('click', () => void updateConversation(activeMatch?.muted ? 'unmute' : 'mute'))
chatArchive.addEventListener('click', () => void updateConversation(activeMatch?.archived ? 'unarchive' : 'archive'))
chatUnmatch.addEventListener('click', () => void updateConversation('unmatch'))

chatForm.addEventListener('submit', async event => {
  event.preventDefault()
  const session = idToken
  const match = activeMatch
  const text = chatInput.value.trim()
  if (!session || !match || !text) return
  if (/[<>]/.test(text)) {
    matchesStatus.textContent = 'Remove angle brackets from your message.'
    return
  }
  chatSend.disabled = true
  matchesStatus.textContent = 'Sending…'
  try {
    const response = await fetch('/api/messages', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${session}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: match.matchId, text }),
    })
    const data = await response.json().catch(() => ({}))
    if (session !== idToken) return
    if (response.status === 401) return clearSession('Your sign-in expired. Please sign in again.')
    if (!response.ok) {
      matchesStatus.textContent = data.error || 'Could not send message.'
      return
    }
    chatInput.value = ''
    matchesStatus.textContent = ''
    await openConversation(match)
  } catch {
    if (session === idToken) matchesStatus.textContent = 'Could not send message right now.'
  } finally {
    chatSend.disabled = false
  }
})
const chatBlock = document.querySelector('#chat-block')
const chatReport = document.querySelector('#chat-report')
const reportForm = document.querySelector('#report-form')
const reportReason = document.querySelector('#report-reason')
const reportDetails = document.querySelector('#report-details')
const reportCancel = document.querySelector('#report-cancel')
const reportSubmit = document.querySelector('#report-submit')

function getMatchTargetUid(match) {
  return match?.partnerUid || match?.targetUid || match?.uid || ''
}

chatBlock.addEventListener('click', async () => {
  const session = idToken
  const match = activeMatch
  const targetUid = getMatchTargetUid(match)
  if (!session || !match || !targetUid) {
    matchesStatus.textContent = 'Could not identify this user.'
    return
  }
  if (!confirm('Block this person? They will be removed from your matches and discovery.')) return
  chatBlock.disabled = true
  matchesStatus.textContent = 'Blocking…'
  try {
    const response = await fetch('/api/safety', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${session}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'block', targetUid }),
    })
    const data = await response.json().catch(() => ({}))
    if (session !== idToken) return
    if (response.status === 401) return clearSession('Your sign-in expired. Please sign in again.')
    if (!response.ok) {
      matchesStatus.textContent = data.error || 'Could not block user.'
      return
    }
    toast('User blocked.')
    void loadMatches()
  } catch {
    if (session === idToken) matchesStatus.textContent = 'Could not block user right now.'
  } finally {
    chatBlock.disabled = false
  }
})

chatReport.addEventListener('click', () => {
  if (!activeMatch) return
  reportForm.hidden = !reportForm.hidden
})

reportCancel.addEventListener('click', () => {
  reportForm.reset()
  reportForm.hidden = true
})

reportForm.addEventListener('submit', async event => {
  event.preventDefault()
  const session = idToken
  const match = activeMatch
  const targetUid = getMatchTargetUid(match)
  const details = reportDetails.value.trim()
  if (!session || !match || !targetUid) {
    matchesStatus.textContent = 'Could not identify this user.'
    return
  }
  if (/[<>]/.test(details)) {
    matchesStatus.textContent = 'Remove angle brackets from report details.'
    return
  }
  reportSubmit.disabled = true
  matchesStatus.textContent = 'Submitting report…'
  try {
    const response = await fetch('/api/safety', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${session}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'report',
        targetUid,
        reason: reportReason.value,
        details,
        matchId: match.matchId,
      }),
    })
    const data = await response.json().catch(() => ({}))
    if (session !== idToken) return
    if (response.status === 401) return clearSession('Your sign-in expired. Please sign in again.')
    if (!response.ok) {
      matchesStatus.textContent = data.error || 'Could not submit report.'
      return
    }
    reportForm.reset()
    reportForm.hidden = true
    toast('Report submitted.')
    matchesStatus.textContent = 'Report submitted for review.'
  } catch {
    if (session === idToken) matchesStatus.textContent = 'Could not submit report right now.'
  } finally {
    reportSubmit.disabled = false
  }
})
async function showDailySeven(profile = currentProfile, view = 'pack') {
  const session = idToken
  currentProfile = profile
  setupPanel.hidden = true
  authPanel.hidden = true
  settingsView.prepend(privacyPanel)
  verificationSection.hidden = false
  dailySevenPanel.hidden = false
  disposeEditor?.()
  disposeEditor = null
  // Isolate optional views so a module error cannot disable account recovery.
  for (const tab of views) tab.disabled = true
  const [editor, cards] = await Promise.allSettled([
    import('./private-editor.mjs'), import('./account-cards.mjs'),
  ])
  if (session !== idToken) return
  const discoverCards = cards.status === 'fulfilled' && cards.value.discoverCards
  if (editor.status === 'fulfilled') {
    try {
      disposeEditor = editor.value.editCard(editorHost, profile, saveCard,
        discoverCards ? () => selectView('pack') : null)
    } catch {
      editorHost.shadowRoot?.replaceChildren()
    }
  }
  for (const tab of views) {
    tab.disabled = tab.dataset.view === 'me' ? !disposeEditor :
      tab.dataset.view !== 'settings' && !discoverCards
  }
  document.querySelector('#account-fallback').hidden = Boolean(discoverCards && disposeEditor)
  if (!discoverCards || (view === 'me' && !disposeEditor)) {
    selectView(view === 'me' && disposeEditor ? 'me' : 'settings')
    return
  }
  dailySevenStatus.textContent = 'Checking pilot availability…'
  discovery.shadowRoot?.replaceChildren()
  activeMatch = null
  matchesList.replaceChildren()
  chatMessages.replaceChildren()
  chatPanel.hidden = true
  matchesStatus.textContent = ''
  selectView(view)

  try {
    if (previewDeck) {
      dailySevenStatus.textContent = 'Preview · Fictional profiles only'
      discoverCards(discovery, previewDeck, true)
      return
    }
    const response = await fetch('/api/daily-seven', {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    })
    const body = await response.json().catch(() => ({}))
    if (!session || session !== idToken) return
    if (response.status === 401) {
      clearSession('Your sign-in expired. Please sign in again.')
      return
    }
    if (!response.ok) {
      dailySevenStatus.textContent = body.error || 'Daily Seven is temporarily unavailable.'
      return
    }
  const cards =
      body.availability !== 'pilot_closed' && Array.isArray(body.profiles)
        ? body.profiles
        : []
    discoverCards(discovery, cards, false, recordInteraction)
    dailySevenStatus.textContent = body.availability === 'pilot_closed'
      ? 'Discovery isn’t open yet. Photo approval won’t unlock it. Check Settings → Verification.'
      : ''
  } catch {
    if (session === idToken) dailySevenStatus.textContent = 'Could not reach Daily Seven right now.'
  }
}

photoInput.addEventListener('change', async () => {
  const [file] = photoInput.files ?? []
  if (!file) return
  photoController?.abort()
  const controller = new AbortController()
  photoController = controller
  photoProcessing = true
  profileForm.querySelector('button[type="submit"]').disabled = true
  photoStatus.textContent = 'Preparing your photo...'
  try {
    const photo = await localPhoto(file, controller.signal, MAX_PROFILE_PHOTO_LENGTH)
    if (photoController !== controller) return
    selectedPhoto = photo
    renderProfilePhoto(selectedPhoto)
    photoStatus.textContent = 'Photo ready. It will be saved with your private profile.'
  } catch (error) {
    if (photoController === controller) {
      photoStatus.textContent = error.message || 'Could not process this photo.'
    }
  } finally {
    if (photoController === controller) {
      photoController = null
      photoProcessing = false
      profileForm.querySelector('button[type="submit"]').disabled = false
    }
  }
})

addInterestButton.addEventListener('click', () => addInterest(interestInput.value))
interestInput.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    addInterest(interestInput.value)
  }
})
moreInterestsButton.addEventListener('click', () => {
  interestOffset = (interestOffset + 8) % suggestions.length
  renderInterests()
})
renderProfilePhoto('')
renderInterests()

async function loadProfile() {
  const epoch = sessionVersion
  const loading = document.querySelector('#profile-loading')
  loading.hidden = false
  try {
    const response = await fetch('/api/profile', {
      headers: { Authorization: `Bearer ${idToken}` },
    })
    const body = await response.json().catch(() => ({}))
    if (epoch !== sessionVersion) return
    if (response.status === 401) {
      clearSession('Your sign-in expired. Please sign in again.')
      return
    }
    if (!response.ok) {
      clearSession(body.error || 'Could not load your profile. Please sign in again.')
      return
    }
    loading.hidden = true
    const profile = body.profile
    if (Number.isInteger(profile?.age)) {
      await showDailySeven(profile)
    } else if (profile === null || profile?.displayName) {
      showProfileForm('setup', profile)
    } else {
      clearSession('Incomplete profile response. Please sign in again.')
    }
  } catch {
    if (epoch !== sessionVersion) return
    clearSession('Could not reach the profile service. Please sign in again.')
  } finally {
    loading.hidden = true
  }
}

accountForm.addEventListener('input', () => {
  resendVerification.hidden = true
})

accountMode?.addEventListener('click', () => {
  resendVerification.hidden = true
  setAuthMode(authMode === 'signin' ? 'signup' : 'signin')
  accountStatus.textContent = ''
})

accountForm?.addEventListener('submit', async event => {
  const epoch = sessionVersion
  event.preventDefault()
  if (authSubmit.disabled) return
  if (authMode === 'signup' && !validateSchoolEmail()) return
  const resending = authMode === 'signin' && event.submitter === resendVerification
  if (!navigator.onLine) {
    accountStatus.textContent = 'Reconnect to continue. Nothing was sent.'
    return
  }
  maskPassword()
  const form = new FormData(accountForm)
  lockAccountForm(true)
  resendVerification.hidden = !resending
  accountStatus.textContent = resending ? 'Sending a new verification link…'
    : authMode === 'signup' ? 'Creating account...' : 'Signing in...'

  const email = String(form.get('email') ?? '').trim()
  const signingUp = authMode === 'signup'
  try {
    const response = await fetch(signingUp ? '/api/account' : '/api/session', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: String(form.get('password') ?? ''),
        ...(resending ? { action: 'resendVerification' } : {}),
      }),
    })
    const body = await response.json().catch(() => ({}))
    if (epoch !== sessionVersion) return
    if (!response.ok) {
      resendVerification.hidden = signingUp || body.code !== 'EMAIL_NOT_VERIFIED'
      accountStatus.textContent = body.error || (signingUp
        ? 'Could not create the account.'
        : 'Could not sign in.')
      return
    }
    if (resending) {
      resendVerification.hidden = true
      accountStatus.textContent = body.alreadyVerified
        ? 'Your email is already verified. Sign in to continue.'
        : body.verificationSent
          ? 'Verification email sent. Check your inbox and spam folder, open the link, then sign in.'
          : 'Could not confirm delivery. Try signing in again.'
      return
    }
    if (signingUp) {
      accountForm.reset()
      accountForm.elements.email.value = email
      setAuthMode('signin')
      accountStatus.textContent = 'Verification email sent. Open its link, then sign in to set up your account.'
      return
    }
    if (typeof body.idToken !== 'string' || typeof body.email !== 'string' ||
        !['student', 'reviewer'].includes(body.role)) {
      accountStatus.textContent = 'Sign-in response was incomplete. Please try again.'
      return
    }

    if (body.role === 'reviewer') {
      clearSession('Use the separate moderator site to review cases.')
      return
    }
    accountForm.elements.password.value = ''
    accountStatus.textContent = ''
    idToken = body.idToken
    updateActivity()
    privacyPanel.hidden = false
    setupEmail.textContent = `Signed in as ${body.email}.`
    authPanel.hidden = true
    await loadProfile()
  } catch {
    if (epoch !== sessionVersion) return
    accountStatus.textContent = signingUp
      ? 'Could not reach the account service.'
      : 'Could not reach the sign-in service.'
  } finally {
    if (epoch === sessionVersion) lockAccountForm(false)
  }
})

profileNext.addEventListener('click', () => {
  if (profileStep === 0 && !profileForm.reportValidity()) return
  showProfileStep(Math.min(profileSteps.length - 1, profileStep + 1))
})
profileBack.addEventListener('click', () => {
  showProfileStep(Math.max(0, profileStep - 1))
})

profileForm?.addEventListener('submit', async event => {
  const epoch = sessionVersion
  event.preventDefault()
  if (photoProcessing) return
  const photo = selectedPhoto || storedPhoto
  if (!photo) {
    photoStatus.textContent = 'Choose at least one photo before saving your profile.'
    return
  }
  const submit = profileForm.querySelector('button[type="submit"]')
  submit.disabled = true
  profileStatus.textContent = 'Saving your profile...'
  const form = new FormData(profileForm)
  const payload = {
    lastName: String(form.get('lastName') ?? ''),
    displayName: String(form.get('displayName') ?? ''),
    bio: String(form.get('bio') ?? ''),
    interests: selectedInterests,
    photo,
    discoverable: discoverableInput.checked,
  }
  if (profileMode === 'setup') payload.birthDate = birthDateInput.value

  try {
    const response = await fetch('/api/profile', {
      method: profileMode === 'setup' ? 'POST' : 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    })
    const body = await response.json().catch(() => ({}))
    if (epoch !== sessionVersion) return
    if (response.status === 401) {
      clearSession('Your sign-in expired. Please sign in again.')
      return
    }
    if (!response.ok) {
      profileStatus.textContent = body.error || 'Could not save your profile.'
      return
    }
    storedPhoto = body.profile?.photo ?? photo
    selectedPhoto = ''
    photoInput.value = ''
    renderProfilePhoto(storedPhoto)
    await showDailySeven(body.profile, 'me')
  } catch {
    if (epoch !== sessionVersion) return
    profileStatus.textContent = 'Could not reach the profile service.'
  } finally {
    submit.disabled = false
  }
})


startVerification?.addEventListener('click', beginVerification)
submitVerification?.addEventListener('click', submitVerificationRequest)
cancelVerification?.addEventListener('click', () => {
  verificationChallenge = null
  verificationCode.textContent = ''
  resetVerificationPhoto()
  verificationCapture.hidden = true
})

signOut?.addEventListener('click', () => clearSession('Signed out. Sign in to continue.'))
dailySignOut?.addEventListener('click', () => clearSession('Signed out. Sign in to continue.'))

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js', { scope: '/' }).catch(() => {
    toast('Offline app setup failed. The page still works while online.')
  })
}

window.addEventListener('pagehide', () => clearSession())
const acknowledge = document.querySelector('#record-notice')
acknowledge.onclick = () => {
  if (confirm('Save your acknowledgment of privacy notice version 1 to your account?'))
    void privacyRequest({ action: 'acknowledge', version: '1' })
}
function showReceipts(history = []) {
  document.querySelector('#notice-history').textContent = history.map(row =>
    'Notice v' + row.version + ' acknowledged ' + new Date(row.at).toLocaleString()).join(' · ') || 'No saved acknowledgments.'
  acknowledge.hidden = history.some(row => row.version === '1')
}
function showAccountActivity(data) {
  showReceipts(data.history)
  const list = document.querySelector('#app-sessions')
  list.replaceChildren()
  if (!data.sessions?.length) list.textContent = 'No session details available.'
  for (const row of data.sessions || []) {
    const item = document.createElement('p')
    item.textContent = (row.current ? 'This session' : 'Other session') + ' · started ' +
      new Date(row.started).toLocaleString() + ' · expires ' + new Date(row.until).toLocaleTimeString()
    if (!row.current) {
      const end = document.createElement('button')
      end.type = 'button'
      end.textContent = 'End session'
      end.onclick = () => {
        if (confirm('End this app session?')) void privacyRequest({ action: 'end-session', session: row.id })
      }
      item.append(end)
    }
    list.append(item)
  }
  const notes = document.querySelector('#admin-updates')
  const messages = []
  const others = data.sessions?.filter(row => !row.current).length
  if (others) messages.push('Other unexpired sessions · ' + others + '. Check Account security if you only signed in here.')
  if (data.restrictedUntil) messages.push('Staff paused changes until ' + new Date(data.restrictedUntil).toLocaleString() + '. You can appeal under Privacy & help.')
  for (const row of data.requests) {
    if (row.reply || row.state === 'escalated') messages.push(row.kind + ' · ' + (row.reply || 'Escalated for review.'))
  }
  notes.hidden = !messages.length
  notes.textContent = messages.join(' • ')
}
async function privacyRequest(input) {
  if (!idToken || privacyBusy) return
  if (!navigator.onLine) {
    helpStatus.textContent = 'Offline. Reconnect and try again. Nothing was sent.'
    return
  }
  privacyBusy = true
  const epoch = sessionVersion
  const buttons = privacyPanel.querySelectorAll('details:not(#verification-settings) button, #withdraw')
  for (const button of buttons) button.disabled = true
  const section = privacyPanel.querySelector('details[open] .setting-content')
  const container = section || privacyPanel
  container.append(helpStatus)
  helpStatus.textContent = input ? 'Sending request…' : 'Refreshing settings…'
  if (!input) helpList.replaceChildren()
  try {
    const response = await fetch('/api/privacy', {
      method: input ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json',
        ...(input?.action === 'erase' ? { 'X-Confirm-Erasure': 'DELETE' } : {}) },
      body: input ? JSON.stringify(input) : undefined,
    })
    const data = await response.json()
    if (epoch !== sessionVersion) return
    if (response.status === 401) return clearSession('Sign in again to continue.')
    if (response.status === 429 || data.status === 'paused') {
      helpStatus.textContent = response.status === 429
        ? 'Too many requests. Wait a minute and try again.' : 'The service is paused. Try again later.'
      return
    }
    if (response.status === 403 && data.status === 'reauthenticate') {
      helpStatus.textContent = 'For your privacy, sign out and sign in again before retrying this action.'
      return
    }
    if (!response.ok) throw new Error()
    if (input?.action === 'acknowledge') {
      if (!Array.isArray(data.history)) throw new Error()
      showReceipts(data.history)
      helpStatus.textContent = 'Acknowledgment saved.'
      return
    }
    if (input?.action === 'end-session') {
      if (data.status !== 'ended') throw new Error()
      queueMicrotask(() => { if (epoch === sessionVersion) void privacyRequest() })
      return
    }
    if (Object.hasOwn(data, 'pausedUntil')) reflectPause(data.pausedUntil)
    if (['pause-changes','resume-changes'].includes(input?.action)) {
      if (!Object.hasOwn(data, 'pausedUntil')) throw new Error()
      helpStatus.textContent = data.pausedUntil ? 'Changes paused.' : 'Changes resumed.'
      return
    }
    if (input?.action === 'export') {
      if (!data.account?.email) throw new Error()
      const url = URL.createObjectURL(new Blob([JSON.stringify(data.account, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.download = 'kinda-private-data.json'
      link.href = url
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      helpStatus.textContent = 'Download requested. Store your file privately.'
      return
    }
    if (input?.action === 'signout-all') {
      if (data.status !== 'revoked') throw new Error()
      sessionChannel?.postMessage('end')
      return clearSession('Sessions revoked. Sign in again to continue.')
    }
    if (input?.action === 'erase') {
      if (['deleted','pending'].includes(data.status)) sessionChannel?.postMessage('end')
      if (data.status === 'deleted') return clearSession('Your account and primary records were deleted.')
      if (data.status === 'pending') return clearSession('Deletion is incomplete. Contact staff to verify the outcome.')
      if (data.status !== 'manual') throw new Error()
      helpStatus.textContent = 'Staff review is required. Use Request account deletion below.'
      return
    }
    if (input?.action === 'withdraw' && !Number.isInteger(data.withdrawn)) throw new Error()
    if (data.preferences) {
      const prefs = data.preferences
      for (const key of alertKeys) alertField(key).checked = prefs.categories[key]
      for (const key of ['globalPrivacy','muteAll']) alerts.elements[key].checked = prefs[key]
      for (const key of ['start','end']) alerts.elements[key].value = clockText(prefs.quietHours[key])
      alerts.hidden = false
    }
    if (input?.preferences) {
      helpStatus.textContent = 'Notification preferences saved.'
    } else if (!input) {
      showAccountActivity(data)
      const deletion = data.requests.find(row => row.kind === 'deletion')
      deletionStatus.textContent = deletion ? 'Request status · ' + deletion.state + ' · ' +
        new Date(deletion.updated || deletion.created).toLocaleString() +
        (deletion.state === 'reviewed' ? '. Review alone does not confirm erasure.' : '. Awaiting staff follow-up.') : ''
      deletionButton.hidden = Boolean(deletion && deletion.state !== 'reviewed')
      for (const row of data.requests) {
        const item = document.createElement('li')
        const label = [...helpKind.options].find(option => option.value === row.kind)
        item.textContent = (label?.textContent || 'Account deletion') + ' · ' + row.state + ' · ' + new Date(row.created).toLocaleDateString()
        if (row.topic) item.append(document.createTextNode(' · ' + row.topic))
        if (row.reply) {
          const reply = document.createElement('p')
          reply.textContent = row.reply
          item.append(reply)
        }
        if (row.events?.length) {
          const events = document.createElement('ol')
          for (const change of row.events) {
            const line = document.createElement('li')
            line.textContent = change.action + ' · ' + new Date(change.at).toLocaleString()
            events.append(line)
          }
          item.append(events)
        }
        helpList.append(item)
      }
      helpStatus.textContent = document.querySelector('#support-settings').open && !data.requests.length ? 'No recent requests.' : ''
    } else if (input.action === 'withdraw') {
      helpStatus.textContent = data.withdrawn ? 'Pending evidence removed.' : 'No pending reviews found.'
      refreshReview()
    } else {
      helpList.replaceChildren()
      if (input.kind === 'deletion') {
        deletionStatus.textContent = 'Request status · ' + data.status
        deletionButton.hidden = true
      }
      helpStatus.textContent = 'Request status · ' + data.status + '. Use Check requests for updates.'
    }
  } catch {
    if (epoch !== sessionVersion) return
    if (input?.action === 'erase') {
      return clearSession('Deletion could not be confirmed. Check with staff before retrying.')
    }
    if (input?.action === 'signout-all') {
      return clearSession('This tab signed out. Sign-out on other devices could not be confirmed.')
    }
    if (!input) {
      helpStatus.textContent = 'Could not refresh settings. Previously loaded information may be out of date.'
      const retry = document.createElement('button')
      retry.type = 'button'
      retry.className = 'mode-switch'
      retry.textContent = 'Retry loading settings'
      retry.onclick = () => {
        helpStatus.tabIndex = -1
        helpStatus.focus()
        void privacyRequest()
      }
      helpStatus.append(retry)
    } else {
      helpStatus.textContent = 'Could not confirm the result. Check the status before trying again.'
    }
  } finally {
    if (epoch === sessionVersion) {
      privacyBusy = false
      for (const button of buttons) button.disabled = false
      eraseConfirm.oninput()
    }
  }
}
deletionButton.onclick = () => {
  if (confirm('Send an account deletion request to staff? Once completed, deletion is permanent.')) {
    void privacyRequest({ kind: 'deletion' })
  }
}
document.querySelector('#check-help').onclick = () => privacyRequest()
document.querySelector('#send-help').onclick = () => {
  if (confirm('Send this request to safety staff? ' + helpKind.selectedOptions[0].textContent)) {
    void privacyRequest({ kind: helpKind.value, topic: helpTopic.value })
  }
}
document.querySelector('#withdraw').onclick = () => {
  if (privacyBusy || enrollmentBusy || verificationBusy || startVerification.disabled) {
    helpStatus.textContent = 'Please wait for the current upload to finish, then try again.'
    return
  }
  if (!confirm('Remove all pending review evidence? Completed reviews will stay on file.')) return
  enrollmentVersion++
  reviewVersion++
  verificationChallenge = null
  verificationCode.textContent = ''
  verificationCapture.hidden = true
  resetVerificationPhoto()
  enrollmentScreenshot.value = ''
  enrollmentConsent.checked = false
  updateEnrollmentSubmit()
  void privacyRequest({ action: 'withdraw' })
}

const colorMode = document.querySelector('#theme-mode')
const reduceMotion = document.querySelector('#reduce-motion')
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const displayKey = 'kinda.account.display.v1'
function applyDisplay() {
  const dark = colorMode.value === 'dark' || (colorMode.value === 'auto' && systemDark.matches)
  for (const el of [document.documentElement, editorHost, discovery]) {
    el.classList.toggle('dark', dark)
    el.classList.toggle('reduce-motion', reduceMotion.checked)
  }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#1d141c' : '#fff7f1')
}
function saveDisplay() {
  applyDisplay()
  const status = document.querySelector('#display-status')
  try {
    if (colorMode.value === 'auto' && !reduceMotion.checked) localStorage.removeItem(displayKey)
    else localStorage.setItem(displayKey, JSON.stringify({ theme: colorMode.value, reduced: reduceMotion.checked }))
    status.textContent = 'Updated on this device.'
  } catch {
    status.textContent = 'Storage is blocked. Changes apply to this tab only.'
  }
}
try {
  const saved = JSON.parse(localStorage.getItem(displayKey))
  if (['dark','light','auto'].includes(saved?.theme)) colorMode.value = saved.theme
  reduceMotion.checked = saved?.reduced === true
} catch { /* Keep device defaults when browser storage is disabled. */ }
systemDark.addEventListener('change', applyDisplay)
colorMode.onchange = reduceMotion.onchange = saveDisplay
document.querySelector('#reset-display').onclick = () => {
  colorMode.value = 'auto'
  reduceMotion.checked = false
  saveDisplay()
}
applyDisplay()
