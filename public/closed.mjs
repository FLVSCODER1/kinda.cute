import { bindWrapper, tear, deal, flip } from './pack.mjs'
import { clean, key, suggestions } from './interests.mjs'
import { localPhoto, verificationPhotoInfo } from './photo.mjs'

const installButton = document.querySelector('#install')
const notice = document.querySelector('#notice')
const palette = document.querySelector('#palette')
function applyTheme(dark) {
  document.documentElement.classList.toggle('night', dark)
  palette.setAttribute('aria-pressed', String(dark))
  palette.textContent = dark ? '☀' : '☾'
}
palette.addEventListener('click', () => applyTheme(!document.documentElement.classList.contains('night')))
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
const dailySevenSummary = document.querySelector('#daily-seven-summary')
const dailySevenStatus = document.querySelector('#daily-seven-status')
const dailySevenCards = document.querySelector('#daily-seven-cards')
const editProfile = document.querySelector('#edit-profile')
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
const reviewPanel = document.querySelector('#review-panel')
const reviewStatus = document.querySelector('#review-status')
const reviewRequests = document.querySelector('#review-requests')
const reviewSignOut = document.querySelector('#review-sign-out')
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
let storedPhoto = ''
let selectedPhoto = ''
let selectedInterests = []
let interestOffset = 0
let photoProcessing = false
let photoController = null
let profileMode = 'setup'
let profileStep = 0
let currentProfile = null
let accountRole = 'student'
let verificationChallenge = null
let reviewImageUrls = []
const MAX_PROFILE_PHOTO_LENGTH = 700 * 1024

function setAuthMode(mode) {
  authMode = mode
  const signingUp = mode === 'signup'
  authDescription.textContent = signingUp
    ? 'Create an account with your verified Allen ISD student email.'
    : 'Sign in with your verified student account or authorized reviewer account.'
  authSubmit.textContent = signingUp ? 'Create account' : 'Sign in'
  accountMode.textContent = signingUp
    ? 'Already have an account? Sign in'
    : 'New here? Create an account'
  accountForm.elements.password.autocomplete = signingUp ? 'new-password' : 'current-password'
  document.title = `kinda. · ${signingUp ? 'Create account' : 'Sign in'}`
}

const prompts = [
  'My current obsession',
  'A song I never skip',
  'My ideal Saturday',
  'Something I want to learn',
  'My most underrated talent',
  'Ask me about…',
]
const answers = prompts.map((prompt, index) => {
  const field = document.createElement('input')
  field.maxLength = 120
  field.id = 'answer-' + index
  const label = document.createElement('label')
  label.htmlFor = field.id
  label.textContent = prompt
  document.querySelector('#prompt-fields').append(label, field)
  return field
})

function clearSession(message = '') {
  resetVerificationPhoto()
  clearReviewImages()
  photoController?.abort()
  photoController = null
  photoProcessing = false
  idToken = ''
  storedPhoto = ''
  selectedPhoto = ''
  selectedInterests = []
  currentProfile = null
  stage.replaceChildren()
  grid.replaceChildren()
  document.querySelector('#my-answers').replaceChildren()
  dailySevenCards.replaceChildren()
  dailySevenSummary.textContent = ''
  verificationStatus.textContent = ''
  reviewVersion++
  enrollmentVersion++
  document.querySelector('#school-queue').replaceChildren()
  document.querySelector('#enrollment-status').textContent = ''
  accountRole = 'student'
  verificationChallenge = null
  profileMode = 'setup'
  profileStep = 0
  setupPanel.hidden = true
  dailySevenPanel.hidden = true
  reviewPanel.hidden = true
  verificationCapture.hidden = true
  authPanel.hidden = false
  profileForm.reset()
  accountForm.reset()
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
  document.querySelector('#cancel-edit').hidden = mode !== 'edit'
  document.querySelector('#prompt-editor').open = false
  profileMode = mode
  currentProfile = profile
  authPanel.hidden = true
  dailySevenPanel.hidden = true
  reviewPanel.hidden = true
  setupPanel.hidden = false
  profileForm.reset()
  answers.forEach((field, index) => { field.value = profile?.prompts?.[index] ?? '' })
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

function renderDailySeven(profiles) {
  dailySevenCards.replaceChildren()
  for (const profile of profiles) {
    if (!profile || typeof profile.displayName !== 'string' ||
        typeof profile.photo !== 'string' || !profile.photo.startsWith('data:image/jpeg;base64,')) continue
    const card = document.createElement('article')
    card.className = 'daily-seven-card'
    const image = new Image()
    image.alt = ''
    image.src = profile.photo
    const content = document.createElement('div')
    const heading = document.createElement('h2')
    heading.textContent = Number.isInteger(profile.age)
      ? `${profile.displayName}, ${profile.age}`
      : profile.displayName
    const bio = document.createElement('p')
    bio.textContent = profile.bio || ''
    const interests = document.createElement('p')
    interests.className = 'daily-seven-interests'
    interests.textContent = Array.isArray(profile.interests) ? profile.interests.join(' · ') : ''
    content.append(heading, bio, interests)
    card.append(image, content)
    dailySevenCards.append(card)
  }
}

function clearReviewImages() {
  for (const url of reviewImageUrls) URL.revokeObjectURL(url)
  reviewImageUrls = []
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
    verificationStatus.textContent = 'Could not reach identity review.'
  } finally {
    startVerification.disabled = false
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

async function submitVerificationRequest() {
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

  submitVerification.disabled = true
  verificationCaptureStatus.textContent = 'Submitting your private photo...'
  try {
    const photo = await jpegDataUrl(file)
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
    verificationCaptureStatus.textContent = error.message || 'Could not prepare the photo.'
  } finally {
    submitVerification.disabled = false
  }
}

function renderReviewQueue(requests) {
  clearReviewImages()
  reviewRequests.replaceChildren()
  if (!requests.length) {
    reviewStatus.textContent = 'No pending requests.'
    return
  }
  reviewStatus.textContent = `${requests.length} pending request${requests.length === 1 ? '' : 's'}.`
  for (const request of requests) {
    const card = document.createElement('article')
    card.className = 'review-request'
    const heading = document.createElement('h2')
    heading.textContent = request.displayName || 'Student account'
    const account = document.createElement('p')
    account.textContent = request.email
    const challenge = document.createElement('p')
    challenge.textContent = `One-time code: ${request.code}`
    const submitted = document.createElement('p')
    submitted.textContent = `Submitted: ${new Date(request.submittedAt).toLocaleString()}`
    const imageStatus = document.createElement('p')
    imageStatus.className = 'field-status'
    imageStatus.textContent = 'Load the private original to review it.'
    const loadImage = document.createElement('button')
    loadImage.type = 'button'
    loadImage.textContent = 'Load private photo'
    let privatePhotoUrl = ''
    const decisionButtons = document.createElement('div')
    decisionButtons.className = 'daily-seven-actions'
    const approve = document.createElement('button')
    approve.type = 'button'
    approve.textContent = 'Approve identity match'
    approve.disabled = true
    const reject = document.createElement('button')
    reject.type = 'button'
    reject.textContent = 'Reject'
    reject.disabled = true

    loadImage.addEventListener('click', async () => {
      loadImage.disabled = true
      imageStatus.textContent = 'Loading private photo...'
      try {
        const response = await fetch(
          '/api/verification-review',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ action: 'photo', uid: request.uid }),
            cache: 'no-store',
          },
        )
        if (response.status === 401) {
          clearSession('Your reviewer sign-in expired.')
          return
        }
        if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') {
          imageStatus.textContent = 'The private photo is unavailable.'
          return
        }
        privatePhotoUrl = URL.createObjectURL(await response.blob())
        reviewImageUrls.push(privatePhotoUrl)
        const image = new Image()
        image.alt = 'Private identity-review photo'
        image.onload = () => {
          imageStatus.textContent = 'Compare the face and written code with the authorized school source.'
          approve.disabled = false
          reject.disabled = false
        }
        image.onerror = () => {
          URL.revokeObjectURL(privatePhotoUrl)
          reviewImageUrls = reviewImageUrls.filter(url => url !== privatePhotoUrl)
          privatePhotoUrl = ''
          image.remove()
          imageStatus.textContent = 'The private photo could not be displayed; no decision can be recorded.'
        }
        image.src = privatePhotoUrl
        card.insertBefore(image, imageStatus)
      } catch {
        imageStatus.textContent = 'Could not load the private photo.'
      } finally {
        loadImage.disabled = false
      }
    })

    async function decide(decision) {
      approve.disabled = true
      reject.disabled = true
      try {
        const response = await fetch('/api/verification-review', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ uid: request.uid, decision }),
          cache: 'no-store',
        })
        const body = await response.json().catch(() => ({}))
        if (response.status === 401) {
          clearSession('Your reviewer sign-in expired.')
          return
        }
        if (!response.ok) {
          imageStatus.textContent = body.error || 'Could not record this decision.'
          approve.disabled = false
          reject.disabled = false
          return
        }
        URL.revokeObjectURL(privatePhotoUrl)
        reviewImageUrls = reviewImageUrls.filter(url => url !== privatePhotoUrl)
        card.remove()
        await loadReviewerQueue()
      } catch {
        imageStatus.textContent = 'Could not record this decision.'
        approve.disabled = false
        reject.disabled = false
      }
    }

    approve.addEventListener('click', () => decide('approved'))
    reject.addEventListener('click', () => decide('rejected'))
    decisionButtons.append(approve, reject)
    card.append(heading, account, challenge, submitted, loadImage, imageStatus, decisionButtons)
    reviewRequests.append(card)
  }
}

function renderSchoolReview(output, data, item) {
  const form = document.createElement('form')
  form.className = 'account-form'
  const heading = document.createElement('strong')
  heading.textContent = data.firstName + ' ' + data.lastName
  const details = document.createElement('p')
  details.textContent = data.email + ' · DOB ' + new Date(data.birthDate).toISOString().slice(0, 10)
  const notice = document.createElement('p')
  notice.textContent = 'Compare with the live Skyward record only if authorized. Do not upload or copy screenshots.'
  form.append(heading, details, notice)
  const confirmations = [
    ['name', 'First and last names match'],
    ['email', 'School email matches'],
    ['birthday', 'Date of birth matches'],
    ['campus', 'Campus is Allen High School'],
    ['active', 'Enrollment is currently active'],
    ['graduation', 'Graduation year matches the selection below'],
  ]
  for (const [key, label] of confirmations) {
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.name = 'confirmations'
    check.value = key
    check.required = true
    const line = document.createElement('label')
    line.className = 'discoverable-choice'
    line.append(check, label)
    form.append(line)
  }
  const year = document.createElement('select')
  year.setAttribute('aria-label', 'Graduation year')
  year.required = true
  year.add(new Option('Select graduation year', ''))
  for (const choice of data.years) year.add(new Option(choice, choice))
  const approve = document.createElement('button')
  approve.className = 'closed'
  approve.type = 'submit'
  approve.textContent = 'Confirm age and enrollment'
  const decline = document.createElement('button')
  decline.type = 'button'
  decline.className = 'mode-switch'
  decline.textContent = 'Unable to confirm'
  const back = document.createElement('button')
  back.type = 'button'
  back.className = 'mode-switch'
  back.textContent = 'Back to queue'
  back.onclick = () => schoolCheck()
  const target = { uid: item.uid, requestId: item.requestId, ticket: data.ticket }
  decline.onclick = () => {
    if (confirm('Mark this request unconfirmed? The student can retry after 24 hours.')) {
      void schoolCheck({ ...target, action: 'decline' })
    }
  }
  form.onsubmit = event => {
    event.preventDefault()
    void schoolCheck({ ...target, action: 'approve', graduationYear: Number(year.value),
      confirmations: new FormData(form).getAll('confirmations') })
  }
  form.append(year, approve, decline, back)
  output.replaceChildren(form)
  setTimeout(() => {
    if (form.isConnected) output.textContent = 'Review timed out. Refresh the queue to reopen.'
  }, 300_000)
}

let enrollmentVersion = 0
async function schoolCheck(action = null) {
  const version = ++enrollmentVersion
  const staff = accountRole === 'reviewer'
  const output = document.querySelector(staff ? '#school-queue' : '#enrollment-status')
  const request = document.querySelector('#request-enrollment')
  request.hidden = true
  output.textContent = 'Checking availability…'
  try {
    const response = await fetch('/api/enrollment', {
      method: action ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
      cache: 'no-store',
      ...(action ? { body: JSON.stringify(action) } : {}),
    })
    const data = await response.json()
    if (version !== enrollmentVersion) return
    if (response.status === 401) return clearSession('Please sign in again.')
    if (!response.ok) {
      output.textContent = data.status === 'unavailable'
        ? 'School checks are not available yet. No documents or additional photos are needed.'
        : 'Check unavailable. A complete private profile and approved photo review are required.'
      return
    }
    if (staff) {
      if (action?.action === 'inspect') return renderSchoolReview(output, data, action)
      if (action) {
        toast(data.status === 'verified' ? 'School check confirmed.' : 'Marked unconfirmed.')
        return schoolCheck()
      }
      output.textContent = data.requests.length ? 'Compare each pending request with the authorized school source.' : 'No school checks pending.'
      for (const item of data.requests) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'mode-switch'
        button.textContent = 'Check request ' + item.requestId.slice(0, 8)
        button.addEventListener('click', () => schoolCheck({ action: 'inspect', uid: item.uid, requestId: item.requestId }))
        output.append(button)
      }
      return
    }
    const labels = {
      available: 'After photo approval, request a comparison of your name, birthday and school email with authorized school records.',
      pending: 'School check requested. A reviewer will check your age and enrollment.',
      unconfirmed: 'We could not confirm your records. You can request another check now.',
      cooldown: 'We could not confirm your records. Try again 24 hours after the decision.',
      verified: 'Age and current enrollment confirmed. Discovery still requires a separate moderation review.',
    }
    output.textContent = labels[data.status] || 'School check unavailable.'
    request.hidden = !['available', 'unconfirmed'].includes(data.status)
  } catch {
    if (version === enrollmentVersion) output.textContent = 'Unable to reach the school check service.'
  }
}
document.querySelector('#request-enrollment').addEventListener('click', () => schoolCheck({ action: 'request' }))

document.querySelector('#refresh-school')?.addEventListener('click', () => schoolCheck())

async function loadReviewerQueue() {
  void schoolCheck()
  authPanel.hidden = true
  setupPanel.hidden = true
  dailySevenPanel.hidden = true
  reviewPanel.hidden = false
  reviewStatus.textContent = 'Loading pending requests...'
  document.title = 'kinda. · Identity review'
  try {
    const response = await fetch('/api/verification-review', {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    })
    const body = await response.json().catch(() => ({}))
    if (response.status === 401) {
      clearSession('Your reviewer sign-in expired.')
      return
    }
    if (!response.ok) {
      reviewStatus.textContent = body.error || 'Could not load the review queue.'
      return
    }
    renderReviewQueue(Array.isArray(body.requests) ? body.requests : [])
  } catch {
    reviewStatus.textContent = 'Could not reach the review queue.'
  }
}

const views = document.querySelectorAll('.home-nav button')
const reviewView = document.querySelector('#review-view')
function refreshReview() {
  if (idToken && !dailySevenPanel.hidden && !reviewView.hidden &&
      verificationCapture.hidden && !startVerification.disabled) {
    void loadVerificationStatus()
    void schoolCheck()
  }
}

function selectView(view) {
  document.querySelector('#daily-seven-title').hidden = view === 'pack'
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
const stage = document.querySelector('#pack-stage')
const grid = document.querySelector('#pack-grid')
const results = document.querySelector('#pack-results')
const count = document.querySelector('#card-count')
const hint = document.querySelector('#pack-hint')
const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && !!Element.prototype.animate

const intro = document.querySelector('#pack-intro')
const revealAll = document.querySelector('#reveal-all')
revealAll.onclick = () => {
  for (const card of grid.querySelectorAll('.practice-card:not(.revealed)')) card.click()
  document.querySelector('#pack-edit').focus({ preventScroll: true })
}
document.querySelector('#open-today').onclick = () => stage.querySelector('.packet')?.click()
function dealPreview(origin) {
  intro.hidden = true
  revealAll.hidden = false
  grid.replaceChildren()
  let revealed = 0
  count.textContent = 'Tap to flip · 0 of 7 revealed'
  for (const [index, prompt] of ['My profile', ...prompts].entries()) {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'practice-card'
    card.textContent = '♥'
    card.setAttribute('aria-label', 'Reveal card ' + (index + 1))
    card.addEventListener('click', () => {
      const back = card.cloneNode(true)
      card.removeAttribute('aria-label')
      card.classList.add('revealed')
      card.replaceChildren()
      const title = document.createElement('strong')
      title.textContent = prompt
      const answer = document.createElement('span')
      if (index === 0) {
        const photo = document.createElement('img')
        photo.alt = ''
        photo.src = currentProfile.photo
        card.append(photo)
        title.textContent = currentProfile.displayName
        answer.textContent = currentProfile.bio || currentProfile.interests.join(' · ') || 'Add a bio'
      } else {
        answer.textContent = currentProfile.prompts?.[index - 1] || 'Add an answer in Me'
      }
      card.append(title, answer)
      count.textContent = ++revealed + ' of 7 revealed · Private preview'
      if (revealed === 7) revealAll.hidden = true
      if (motion()) flip(card, back, 0)
    }, { once: true })
    grid.append(card)
  }
  results.hidden = false
  if (motion()) deal([...grid.children], origin)
  grid.firstElementChild.focus({ preventScroll: true })
}

function sealPack() {
  intro.hidden = false
  document.querySelector('#edition-date').textContent = '✦  ' + new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'short', day: 'numeric',
  }).format(new Date())
  grid.replaceChildren()
  results.hidden = true
  hint.hidden = false
  stage.hidden = false
  stage.replaceChildren(document.querySelector('#foil').content.cloneNode(true))
  const packet = stage.querySelector('.packet')
  async function open(direction = 1, progress = 0) {
    if (packet.disabled || !currentProfile) return
    packet.disabled = true
    const origin = packet.getBoundingClientRect()
    if (motion()) await tear(packet, direction, progress)
    if (!packet.isConnected) return
    stage.hidden = true
    hint.hidden = true
    dealPreview(origin)
  }
  bindWrapper(packet, open, motion)
  stage.onclick = event => {
    if (packet.contains(event.target)) void open()
  }
}
document.querySelector('#repack').addEventListener('click', () => {
  sealPack()
  stage.querySelector('button').focus()
})
document.querySelector('#pack-edit').addEventListener('click', () => {
  showProfileForm('edit', currentProfile)
  document.querySelector('#prompt-editor').open = true
  answers.find(field => !field.value.trim())?.focus()
})
document.querySelector('#refresh-review').addEventListener('click', refreshReview)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshReview()
})
document.querySelector('#cancel-edit').addEventListener('click', () => {
  if (!idToken || profileSubmit.disabled) return
  photoController?.abort()
  void showDailySeven(currentProfile, 'me')
})

async function showDailySeven(profile = currentProfile, view = 'pack') {
  const session = idToken
  currentProfile = profile
  setupPanel.hidden = true
  authPanel.hidden = true
  reviewPanel.hidden = true
  dailySevenPanel.hidden = false
  dailySevenSummary.textContent = 'Private preview · Age is self-reported. ' +
    (profile.discoverable ? 'You opted in for future review.' : 'Discovery is off.')
  dailySevenStatus.textContent = 'Checking pilot availability…'
  sealPack()
  renderDailySeven([profile])
  const list = document.querySelector('#my-answers')
  list.replaceChildren()
  for (const [i, answer] of (profile.prompts ?? []).entries()) {
    if (!answer) continue
    const section = document.createElement('section')
    const title = document.createElement('strong')
    title.textContent = prompts[i]
    const body = document.createElement('p')
    body.textContent = answer
    section.append(title, body)
    list.append(section)
  }
  selectView(view)

  try {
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
    dailySevenStatus.textContent = body.availability === 'pilot_closed'
      ? '7 cards · Private practice pack'
      : 'Discovery is unavailable.'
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
  const loading = document.querySelector('#profile-loading')
  loading.hidden = false
  try {
    const response = await fetch('/api/profile', {
      headers: { Authorization: `Bearer ${idToken}` },
    })
    const body = await response.json().catch(() => ({}))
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
  event.preventDefault()
  const submit = accountForm.querySelector('button[type="submit"]')
  if (submit.disabled) return
  const resending = authMode === 'signin' && event.submitter === resendVerification
  submit.disabled = true
  accountMode.disabled = true
  resendVerification.disabled = true
  resendVerification.hidden = !resending
  accountStatus.textContent = resending ? 'Sending a new verification link…'
    : authMode === 'signup' ? 'Creating account...' : 'Signing in...'

  const form = new FormData(accountForm)
  const email = String(form.get('email') ?? '').trim()
  const signingUp = authMode === 'signup'
  try {
    const response = await fetch(signingUp ? '/api/account' : '/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: String(form.get('password') ?? ''),
        ...(resending ? { action: 'resendVerification' } : {}),
      }),
    })
    const body = await response.json().catch(() => ({}))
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

    idToken = body.idToken
    accountRole = body.role
    setupEmail.textContent = `Signed in as ${body.email}.`
    authPanel.hidden = true
    if (accountRole === 'reviewer') {
      await loadReviewerQueue()
    } else {
      await loadProfile()
    }
  } catch {
    accountStatus.textContent = signingUp
      ? 'Could not reach the account service.'
      : 'Could not reach the sign-in service.'
  } finally {
    submit.disabled = false
    accountMode.disabled = false
    resendVerification.disabled = false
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
    prompts: answers.map(field => field.value),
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
    profileStatus.textContent = 'Could not reach the profile service.'
  } finally {
    submit.disabled = false
  }
})

editProfile?.addEventListener('click', () => {
  if (idToken) showProfileForm('edit', currentProfile)
})

startVerification?.addEventListener('click', beginVerification)
submitVerification?.addEventListener('click', submitVerificationRequest)
cancelVerification?.addEventListener('click', () => {
  verificationChallenge = null
  resetVerificationPhoto()
  verificationCapture.hidden = true
})

signOut?.addEventListener('click', () => clearSession('Signed out. Sign in to continue.'))
dailySignOut?.addEventListener('click', () => clearSession('Signed out. Sign in to continue.'))
reviewSignOut?.addEventListener('click', () => clearSession('Signed out. Sign in to continue.'))

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js', { scope: '/' }).catch(() => {
    toast('Offline app setup failed. The page still works while online.')
  })
}
