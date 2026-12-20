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
    toast('Use your browser menu to add kinda. to your home screen.')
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

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js', { scope: '/' }).catch(() => {
    toast('Offline app setup failed. The page still works while online.')
  })
}
