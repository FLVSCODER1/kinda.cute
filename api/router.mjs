import conversations from './_handlers/conversations.mjs'
import dailySeven from './_handlers/daily-seven.mjs'
import interactions from './_handlers/interactions.mjs'
import messages from './_handlers/messages.mjs'
import moderation from './_handlers/moderation.mjs'
import safety from './_handlers/safety.mjs'

const routes = {
  conversations,
  'daily-seven': dailySeven,
  interactions,
  messages,
  moderation,
  safety,
}

export default async function handler(req, res) {
  const url = new URL(req.url || '', 'https://local.invalid')
  const name = url.searchParams.get('route') || url.pathname.replace(/^\/api\/+/u, '').split('/')[0]
  const target = routes[name]
  if (!target) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(404).json({ error: 'Not found.' })
  }
  return target(req, res)
}