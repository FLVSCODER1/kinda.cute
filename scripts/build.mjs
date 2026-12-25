import { createHash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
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

const demoFiles = ['public/deck.mjs', 'public/samples.html']
const appFiles = [
  'public/private-editor.mjs',
  'public/account-cards.mjs',
  'public/art.mjs',
  'public/pack.mjs',
  'public/editor.mjs',
  'public/editor.css',
  'public/customize.mjs',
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
    ? [...appFiles, ...demoFiles, ...pwaFiles, 'preview/index.html', 'preview/lab.mjs', 'src/enrollment.mjs']
    : [...appFiles, ...pwaFiles]
  await rm(destination, { recursive: true, force: true })
  await mkdir(destination, { recursive: true })
  await Promise.all(files.map(async file => {
    const name =
      ({
        'public/closed.html': 'index.html',
        'public/closed.css': 'app.css',
        'public/closed.mjs': 'app.mjs',
        'preview/index.html': 'lab.html',
      })[file] || file.split('/').at(-1)
    await copyFile(resolve(root, file), resolve(destination, name))
  }))
  // Shadow roots isolate original card styles from account setup and review.
  const css = await readFile(resolve(root, 'public/app.css'), 'utf8')
  await writeFile(resolve(destination, 'cards.css'), css.replaceAll(':root.dark', ':host(.dark)').replaceAll(':root', ':host') + `
    :host(.reduce-motion) *, :host(.reduce-motion) *::before, :host(.reduce-motion) *::after {
      animation:none !important; transition:none !important; scroll-behavior:auto !important;
    }
    [hidden] { display: none !important; }
    .card img { max-width: 86%; max-height: 68%; object-fit: cover; }
    article.profile { max-width: 440px; width: 100%; overflow-wrap: anywhere; padding: 20px; }
    article.profile > img, article.profile > svg { max-width: 100%; max-height: 45vh; object-fit: contain; }
    .cards > .actions { width: 100%; }
    .mywords { overflow-wrap: anywhere; }
    .btn:disabled { cursor: default; }
  `)
  if (preview) {
    await buildSamples(destination)
    const client = resolve(destination, 'app.mjs')
    const source = await readFile(client, 'utf8')
    await writeFile(client, source.replace('const previewDeck = null', `
      import { profiles } from './deck.mjs'
      import { sampleCards } from './samples.mjs'
      const previewDeck = profiles.map(([displayName, a, b, bio, color, shape]) => ({
        displayName, interests: [a, b], bio, color, shape, sample: sampleCards.get(displayName),
      }))`))
  }
  const worker = await readFile(resolve(destination, 'service-worker.js'), 'utf8')
  // A rollback must invalidate an incompatible cached shell too.
  const hash = createHash('sha256')
  const names = (await readdir(destination)).sort()
  const assets = await Promise.all(names.map(name => readFile(resolve(destination, name))))
  names.forEach((name, index) => hash.update(name).update(assets[index]))
  const revision = hash.digest('hex').slice(0, 16)
  const previewAssets = preview ? ['/deck.mjs', '/samples.html', '/samples.mjs'] : []
  await writeFile(
    resolve(destination, 'service-worker.js'),
    worker.replace('kinda-app-shell-v17', 'kinda-app-shell-v17-' + revision)
      .replace('const PREVIEW_ASSETS = []', 'const PREVIEW_ASSETS = ' + JSON.stringify(previewAssets)),
  )
  console.log('Built', preview ? 'synthetic protected preview' : 'account-enabled mobile app shell')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await build(resolve(root, 'dist'), process.env.VERCEL_ENV)
}
