import test from 'node:test'
import assert from 'node:assert/strict'
import { verificationPhotoInfo } from '../public/photo.mjs'

const inspect = (size, type = 'image/jpeg') => verificationPhotoInfo({ size, type })

test('verification photo reports exact browser size and MIME type at the boundary', () => {
  assert.deepEqual(inspect(2097152), { details: '2,097,152 bytes · image/jpeg', error: '' })
  assert.match(inspect(2097153).error, /Too large/)
  assert.match(inspect(2097153).details, /2,097,153 bytes/)
  assert.equal(inspect(262054).error, '')
})

test('missing, truncated, unknown and unsupported photos have distinct feedback', () => {
  assert.match(verificationPhotoInfo(null).error, /Choose a new photo/)
  assert.match(inspect(3).error, /incomplete/)
  assert.match(inspect(100, '').error, /could not identify/)
  const heic = inspect(2100000, 'image/heic')
  assert.match(heic.details, /image\/heic/)
  assert.match(heic.error, /Too large.*Unsupported format/)
})
