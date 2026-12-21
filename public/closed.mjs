import { clean, key, suggestions } from './interests.mjs'
import { localPhoto } from './photo.mjs'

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
const accountMode = document.querySelector('#account-mode')
const authPanel = accountForm?.closest('.welcome')
const setupPanel = document.querySelector('#setup-panel')
const setupEmail = document.querySelector('#setup-email')
const profileForm = document.querySelector('#profile-form')
const profileStatus = document.querySelector('#profile-status')
const photoInput = document.querySelector('#profile-photo')
const photoPreview = document.querySelector('#profile-photo-preview')
const photoStatus = document.querySelector('#photo-status')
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
const MAX_PROFILE_PHOTO_LENGTH = 700 * 1024

function setAuthMode(mode) {
  authMode = mode
  const signingUp = mode === 'signup'
  authDescription.textContent = signingUp
    ? 'Create an account with your verified Allen ISD student email.'
    : 'Sign in with your verified Allen ISD student email to set up your account.'
  authSubmit.textContent = signingUp ? 'Create account' : 'Sign in'
  accountMode.textContent = signingUp
    ? 'Already have an account? Sign in'
    : 'New here? Create an account'
  accountForm.elements.password.autocomplete = signingUp ? 'new-password' : 'current-password'
  document.title = `kinda. · ${signingUp ? 'Create account' : 'Sign in'}`
}

function clearSession(message = '') {
  photoController?.abort()
  photoController = null
  photoProcessing = false
  idToken = ''
  storedPhoto = ''
  selectedPhoto = ''
  selectedInterests = []
  setupPanel.hidden = true
  authPanel.hidden = false
  profileForm.reset()
  accountForm.reset()
  photoStatus.textContent = ''
  interestHelp.textContent = 'Choose up to 12 interests from suggestions or add your own.'
  renderProfilePhoto('')
  renderInterests()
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
  profileStatus.textContent = 'Loading your profile...'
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
      profileStatus.textContent = body.error || 'Could not load your profile.'
      return
    }
    const profile = body.profile
    profileForm.elements.displayName.value = profile?.displayName ?? ''
    selectedPhoto = ''
    storedPhoto = profile?.photo ?? ''
    selectedInterests = profile?.interests ?? []
    renderProfilePhoto(storedPhoto)
    renderInterests()
    profileStatus.textContent = profile
      ? 'Your saved profile is loaded. It is not shown to other people.'
      : 'Add your name, at least one photo, and any interests you want to share.'
    photoStatus.textContent = storedPhoto ? 'Saved profile photo loaded.' : 'Choose at least one photo.'
  } catch {
    profileStatus.textContent = 'Could not reach the profile service.'
  }
}

accountMode?.addEventListener('click', () => {
  setAuthMode(authMode === 'signin' ? 'signup' : 'signin')
  accountStatus.textContent = ''
})

accountForm?.addEventListener('submit', async event => {
  event.preventDefault()
  const submit = accountForm.querySelector('button[type="submit"]')
  submit.disabled = true
  accountStatus.textContent = authMode === 'signup' ? 'Creating account...' : 'Signing in...'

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
      }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      accountStatus.textContent = body.error || (signingUp
        ? 'Could not create the account.'
        : 'Could not sign in.')
      return
    }
    if (signingUp) {
      accountForm.reset()
      accountForm.elements.email.value = email
      setAuthMode('signin')
      accountStatus.textContent = 'Verification email sent. Open its link, then sign in to set up your account.'
      return
    }
    if (typeof body.idToken !== 'string' || typeof body.email !== 'string') {
      accountStatus.textContent = 'Sign-in response was incomplete. Please try again.'
      return
    }

    idToken = body.idToken
    setupEmail.textContent = `Signed in as ${body.email}.`
    authPanel.hidden = true
    setupPanel.hidden = false
    document.title = 'kinda. · Set up profile'
    await loadProfile()
  } catch {
    accountStatus.textContent = signingUp
      ? 'Could not reach the account service.'
      : 'Could not reach the sign-in service.'
  } finally {
    submit.disabled = false
  }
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

  try {
    const response = await fetch('/api/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        displayName: String(form.get('displayName') ?? ''),
        bio: '',
        interests: selectedInterests,
        photo,
      }),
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
    photoStatus.textContent = 'Profile photo saved.'
    profileStatus.textContent = 'Profile saved. It will remain private until the safety steps are complete.'
  } catch {
    profileStatus.textContent = 'Could not reach the profile service.'
  } finally {
    submit.disabled = false
  }
})

signOut?.addEventListener('click', () => clearSession('Signed out. Sign in to continue.'))

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js', { scope: '/' }).catch(() => {
    toast('Offline app setup failed. The page still works while online.')
  })
}
