// The only persisted demo state. Never serialize a profile or the deck.
const key = 'kinda.display.v1'
const browserStorage = () => window.localStorage

function displayOnly(value) {
  if (!['pack', 'grid', 'swipe'].includes(value?.mode)) return null
  const { mode, dark, reduce } = value
  if (typeof dark !== 'boolean' || typeof reduce !== 'boolean') return null
  return { mode, dark, reduce }
}

export function loadDisplay(storage = browserStorage) {
  try {
    return displayOnly(JSON.parse(storage().getItem(key)))
  } catch {
    return null
  }
}

export function saveDisplay(value, storage = browserStorage) {
  try {
    const display = displayOnly(value)
    if (!display) return false
    storage().setItem(key, JSON.stringify(display))
    return true
  } catch {
    return false
  }
}

export function clearDisplay(storage = browserStorage) {
  try {
    storage().removeItem(key)
    return true
  } catch {
    return false
  }
}
