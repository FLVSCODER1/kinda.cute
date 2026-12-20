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

// Copy a fixed list. No preview assets, scripts or test records in production.
export async function build(destination, environment) {
  const files = [
    'public/index.html',
    'public/app.css',
    'public/app.mjs',
    'public/customize.mjs',
    'public/deck.mjs',
    'public/art.mjs',
    'public/editor.mjs',
    'public/editor.css',
    'public/interests.mjs',
    'public/pack.mjs',
    'public/preferences.mjs',
    'public/safety.mjs',
    'public/samples.html',
  ]
  if (environment === 'preview') files.push('preview/index.html', 'preview/lab.mjs', 'src/enrollment.mjs')
  await rm(destination, { recursive: true, force: true })
  await mkdir(destination, { recursive: true })
  for (const file of files) {
    const name = file === 'preview/index.html' ? 'lab.html' : file.split('/').at(-1)
    await copyFile(resolve(root, file), resolve(destination, name))
  }
  await buildSamples(destination)
  console.log('Built', environment === 'preview' ? 'synthetic preview' : 'public demo')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await build(resolve(root, 'dist'), process.env.VERCEL_ENV)
}
