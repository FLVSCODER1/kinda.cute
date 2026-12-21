import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

// Use only the checked-in gallery, never submitted profile content.
// Extract the cover and story once so opening a card needs no network requests.
async function buildSamples(destination) {
  const gallery = await readFile(resolve(destination, 'samples.html'), 'utf8')
  const cards = []
  for (const [, name, article] of gallery.matchAll(/<article id="(\w+)">([\s\S]*?)<\/article>/g)) {
    const cover = article.match(/<figure>\s*(<img[^>]+>)/)?.[1]
    const story = article.match(/<\/i>\s*(<p>[\s\S]*?)<\/section>/)?.[1]
    if (!cover || !story) throw new Error('Incomplete sample profile: ' + name)
    cards.push([name, { cover, story }])
  }
  await writeFile(
    resolve(destination, 'samples.mjs'),
    'export const sampleCards = new Map(' + JSON.stringify(cards) + ')\n',
  )
}

const demoFiles = [
  'public/index.html',
  'public/app.css',
  'public/app.mjs',
  'public/customize.mjs',
  'public/deck.mjs',
  'public/art.mjs',
  'public/editor.mjs',
  'public/editor.css',
  'public/interests.mjs',
  'public/photo.mjs',
  'public/pack.mjs',
  'public/preferences.mjs',
  'public/safety.mjs',
  'public/samples.html',
]
const appFiles = [
  'public/closed.html',
  'public/closed.css',
  'public/closed.mjs',
  'public/interests.mjs',
  'public/photo.mjs',
  'public/safety.mjs',
]
const pwaFiles = [
  'public/manifest.webmanifest',
  'public/app-icon.svg',
  'public/app-icon-192.png',
  'public/app-icon-512.png',
  'public/service-worker.js',
]

// Public production serves the account-enabled app shell. Only protected previews include the synthetic demo.
export async function build(destination, environment) {
  const preview = environment === 'preview'
  const files = preview
    ? [...demoFiles, ...pwaFiles, 'preview/index.html', 'preview/lab.mjs', 'src/enrollment.mjs']
    : [...appFiles, ...pwaFiles]
  await rm(destination, { recursive: true, force: true })
  await mkdir(destination, { recursive: true })
  for (const file of files) {
    const name =
      ({
        'public/closed.html': 'index.html',
        'public/closed.css': 'app.css',
        'public/closed.mjs': 'app.mjs',
        'preview/index.html': 'lab.html',
      })[file] || file.split('/').at(-1)
    await copyFile(resolve(root, file), resolve(destination, name))
  }
  if (preview) await buildSamples(destination)
  const worker = await readFile(resolve(destination, 'service-worker.js'), 'utf8')
  const previewAssets = preview
    ? [
        '/editor.css',
        '/customize.mjs',
        '/deck.mjs',
        '/art.mjs',
        '/editor.mjs',
        '/interests.mjs',
        '/pack.mjs',
        '/preferences.mjs',
        '/safety.mjs',
        '/samples.html',
        '/samples.mjs',
      ]
    : []
  await writeFile(
    resolve(destination, 'service-worker.js'),
    worker.replace('const PREVIEW_ASSETS = []', 'const PREVIEW_ASSETS = ' + JSON.stringify(previewAssets)),
  )
  console.log('Built', preview ? 'synthetic protected preview' : 'account-enabled mobile app shell')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await build(resolve(root, 'dist'), process.env.VERCEL_ENV)
}
