import { createHash, randomUUID } from 'node:crypto'

const prefix = 'data:image/jpeg;base64,'
const unavailable = () => new Error('Preview photo service unavailable.')

export function previewPhotos(uid, env = process.env, request = fetch) {
  if (env.VERCEL_ENV !== 'preview' || !uid || uid !== env.CLOUDINARY_PREVIEW_UID) return null
  const cloud = env.CLOUDINARY_CLOUD_NAME?.trim()
  const key = env.CLOUDINARY_API_KEY?.trim()
  const secret = env.CLOUDINARY_API_SECRET?.trim()
  if (!cloud || !/^[\w-]+$/.test(cloud) || !key || !secret) throw unavailable()

  function asset(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw unavailable()
    return 'kinda/preview/' + id
  }

  async function send(action, params, photo) {
    const fields = { ...params, timestamp: String(Math.floor(Date.now() / 1000)), type: 'authenticated' }
    const payload = Object.keys(fields).sort().map(k => k + '=' + fields[k]).join('&')
    const body = new FormData()
    for (const [k, v] of Object.entries(fields)) body.set(k, v)
    body.set('signature', createHash('sha256').update(payload + secret).digest('hex'))
    body.set('api_key', key)
    if (photo) body.set('file', photo)
    const res = await request('https://api.cloudinary.com/v1_1/' + cloud + '/image/' + action,
      { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10000) })
    if (!res.ok) throw unavailable()
    return res.json()
  }

  return {
    async upload(photo) {
      if (!photo.startsWith(prefix) || photo.length > 700 * 1024) throw unavailable()
      const id = randomUUID().replaceAll('-', '')
      const public_id = asset(id)
      const result = await send('upload', { public_id, overwrite: 'false', allowed_formats: 'jpg' }, photo)
      if (result.public_id !== public_id || result.type !== 'authenticated' ||
          result.format !== 'jpg' || result.existing) throw unavailable()
      return id
    },
    async read(id) {
      const path = asset(id) + '.jpg'
      const signature = createHash('sha256').update(path + secret).digest('base64url').slice(0, 8)
      const url = 'https://res.cloudinary.com/' + cloud + '/image/authenticated/s--' + signature + '--/' + path
      const res = await request(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) })
      if (!res.ok || res.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') throw unavailable()
      const chunks = []
      let size = 0
      for await (const chunk of res.body) {
        size += chunk.length
        if (prefix.length + 4 * Math.ceil(size / 3) > 700 * 1024) throw unavailable()
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw unavailable()
      return prefix + bytes.toString('base64')
    },
    async remove(id) {
      const result = await send('destroy', { public_id: asset(id), invalidate: 'true' })
      if (!['ok', 'not found'].includes(result.result)) throw unavailable()
    },
  }
}
