import { clean } from '../public/interests.mjs'
import { roster } from '../public/deck.mjs'
import { findOverlaps } from '../server/interest-model.mjs'

const sampleTopics = roster.map((row) => row.slice(1, 3))
const reply = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      ...(status === 405 ? { Allow: 'POST' } : {}),
    },
  })

// Anonymous, stateless demo only. No identity lookup, persistence or external APIs.
export default {
  async fetch(request) {
    if (request.method !== 'POST') return reply(null, 405)
    const url = new URL(request.url)
    const site = request.headers.get('sec-fetch-site')
    const origin = request.headers.get('origin')
    if ((site !== null && site !== 'same-origin') || (origin !== null && origin !== url.origin))
      return reply(null, 403)
    if (url.search) return reply(null, 400)
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      return reply(null, 415)
    if (!request.body) return reply(null, 400)
    if (Number(request.headers.get('content-length')) > 512) return reply(null, 413)
    let value
    try {
      const stream = request.body.getReader()
      const decoder = new TextDecoder('utf-8', { fatal: true })
      let text = '',
        size = 0
      while (true) {
        const { value: part, done } = await stream.read()
        if (done) break
        size += part.byteLength
        if (size > 512) {
          await stream.cancel()
          return reply(null, 413)
        }
        text += decoder.decode(part, { stream: true })
      }
      value = JSON.parse(text + decoder.decode())
    } catch {
      return reply(null, 400)
    }
    const label = clean(value)
    if (!label) return reply(null, 400)
    return reply(findOverlaps(label, sampleTopics))
  },
}
