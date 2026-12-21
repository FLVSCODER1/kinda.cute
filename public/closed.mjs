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

accountForm?.addEventListener('submit', async event => {
  event.preventDefault()
  const submit = accountForm.querySelector('button[type="submit"]')
  submit.disabled = true
  accountStatus.textContent = 'Creating account...'

  const form = new FormData(accountForm)
  try {
    const response = await fetch('/api/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: String(form.get('email') ?? '').trim(),
        password: String(form.get('password') ?? ''),
      }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      accountStatus.textContent = body.error || 'Could not create the account.'
      return
    }
    if (body.idToken) sessionStorage.setItem('kinda.idToken', body.idToken)
    accountStatus.textContent = 'Account created. Check your student email to verify it.'
    accountForm.reset()
  } catch {
    accountStatus.textContent = 'Could not reach the account service.'
  } finally {
    submit.disabled = false
  }
})

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js', { scope: '/' }).catch(() => {
    toast('Offline app setup failed. The page still works while online.')
  })
}
