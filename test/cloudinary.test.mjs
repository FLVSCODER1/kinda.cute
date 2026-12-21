import test from 'node:test'
import assert from 'node:assert/strict'
import { previewPhotos } from '../server/cloudinary.mjs'

const env = {
  VERCEL_ENV: 'preview', CLOUDINARY_PREVIEW_UID: 'fixture',
  CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'fake', CLOUDINARY_API_SECRET: 'synthetic',
}
const photo = 'data:image/jpeg;base64,/9j/2Q=='

test('requires preview, exact test owner and complete configuration', () => {
  assert.equal(previewPhotos('fixture', { ...env, VERCEL_ENV: 'production' }), null)
  assert.equal(previewPhotos('other', env), null)
  assert.equal(previewPhotos('fixture', {}), null)
  assert.throws(() => previewPhotos('fixture', { ...env, CLOUDINARY_API_SECRET: '' }))
})

test('authenticated upload, server-only read and authenticated destroy', async () => {
  const calls = []
  const photos = previewPhotos('fixture', env, async (url, options) => {
    calls.push(url)
    assert.equal(options.redirect, 'error')
    const body = options.body
    if (!body) return new Response(Buffer.from('/9j/2Q==', 'base64'), { headers: { 'content-type': 'image/jpeg' } })
    assert.equal(body.get('type'), 'authenticated')
    assert.match(body.get('signature'), /^[a-f0-9]{64}$/)
    assert.equal(body.has('api_secret'), false)
    if (url.endsWith('/destroy')) return Response.json({ result: 'ok' })
    assert.equal(body.get('file'), photo)
    assert.equal(body.get('overwrite'), 'false')
    return Response.json({ public_id: body.get('public_id'), type: 'authenticated', format: 'jpg' })
  })
  const id = await photos.upload(photo)
  assert.match(id, /^[a-f0-9]{32}$/)
  assert.equal(await photos.read(id), photo)
  await photos.remove(id)
  assert.match(calls[1], /image\/authenticated\/s--[\w-]{8}--\/kinda\/preview\//)
  assert.ok(calls[1].endsWith(id + '.jpg'))
  assert.ok(calls[2].endsWith('/destroy'))
})

test('rejects public uploads, invalid references and oversized downloads', async () => {
  const photos = previewPhotos('fixture', env, async (_, { body }) => body
    ? Response.json({ public_id: body.get('public_id'), format: 'jpg', type: 'upload' })
    : new Response(new Uint8Array(600000), { headers: { 'content-type': 'image/jpeg' } }))
  await assert.rejects(photos.upload(photo))
  await assert.rejects(photos.read('a'.repeat(32)))
  await assert.rejects(photos.remove('../other'))
  await assert.rejects(photos.read('https://example.com'))
})
