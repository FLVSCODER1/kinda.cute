export const defaultNotificationPreferences = Object.freeze({
  categories: Object.freeze({
    matches: true,
    messages: true,
    checkins: true,
  }),
  globalPrivacy: false,
  muteAll: false,
  quietHours: Object.freeze({ start: 22 * 60, end: 7 * 60 }),
})

export function notificationPreferences(value) {
  if (!value) return { ...defaultNotificationPreferences, categories: { ...defaultNotificationPreferences.categories }, quietHours: { ...defaultNotificationPreferences.quietHours } }
  const quiet = value.quietHours
  if (!Number.isInteger(quiet?.start) || !Number.isInteger(quiet?.end) ||
      quiet.start < 0 || quiet.start >= 1440 || quiet.end < 0 || quiet.end >= 1440) return null
  if (typeof value.globalPrivacy !== 'boolean' || typeof value.muteAll !== 'boolean') return null
  if (!Object.values(value.categories ?? {}).every(value => typeof value === 'boolean')) return null
  return {
    categories: {
      matches: value.categories.matches === true,
      messages: value.categories.messages === true,
      checkins: value.categories.checkins === true,
    },
    globalPrivacy: value.globalPrivacy,
    muteAll: value.muteAll,
    quietHours: { start: quiet.start, end: quiet.end },
  }
}

export function inQuietHours(minute, quietHours) {
  const prefs = notificationPreferences({ categories: defaultNotificationPreferences.categories, globalPrivacy: false, muteAll: false, quietHours })
  if (!prefs || !Number.isInteger(minute) || minute < 0 || minute >= 1440) return false
  const { start, end } = prefs.quietHours
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end
}

export function notificationAllowed(preferences, category, minute) {
  const prefs = notificationPreferences(preferences)
  if (!prefs || !prefs.categories[category] || prefs.muteAll || prefs.globalPrivacy) return false
  return !inQuietHours(minute, prefs.quietHours)
}
