import { copyFile, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

// Copy a fixed list. No preview assets, scripts or test records in production.
export async function build(destination, environment) {
  const files = environment === 'preview'
    ? ['preview/index.html', 'preview/lab.mjs', 'src/enrollment.mjs']
    : ['public/index.html']
  await rm(destination, { recursive: true, force: true })
  await mkdir(destination, { recursive: true })
  for (const file of files) {
    await copyFile(resolve(root, file), resolve(destination, file.split('/').at(-1)))
  }
  console.log('Built', environment === 'preview' ? 'synthetic preview' : 'landing page')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await build(resolve(root, 'dist'), process.env.VERCEL_ENV)
}
