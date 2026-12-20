// Check a normalized copy only. Keep the original spelling in the draft.
export function hasContact(text) {
  const value = text
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[。｡]/gu, '.')
  return (
    /@|\b(?:https?|tel|mailto|sms)\s*:|www\s*\./iu.test(value) ||
    /[\p{L}\p{N}-]\.(?:com|org|net|edu|gov|co|io|gg|me|app|dev|ly|link|info|social|xyz|us|uk|tv|invalid)\b/iu.test(
      value,
    ) ||
    /(?:\p{Nd}[\s.()+‐–—-]*){7}/u.test(value) ||
    /\b(?:ig|insta(?:gram)?|snap(?:chat)?|discord|tiktok)\s*[:=]\s*\S/iu.test(value)
  )
}

export function cardText(text) {
  return hasContact(text) ? '' : text.trim()
}

// Only the editing field keeps flagged text visible so it can be corrected.
export function guardField(input, id) {
  const hint = document.createElement('small')
  hint.id = id
  hint.className = 'contact-warning'
  hint.setAttribute('role', 'status')
  input.setAttribute('aria-describedby', id)
  const anchor = input.closest('label') || input
  anchor.after(hint)
  function update() {
    const blocked = hasContact(input.value)
    input.setAttribute('aria-invalid', String(blocked))
    const message = blocked ? 'Hidden from your card. Remove contact details or links.' : ''
    if (hint.textContent !== message) hint.textContent = message
  }
  input.addEventListener('input', update)
  update()
}
