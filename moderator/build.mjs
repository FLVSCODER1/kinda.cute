import { mkdir, copyFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
for (const name of ['index.html', 'style.css', 'app.mjs']) await copyFile('public/' + name, 'dist/' + name)
await copyFile(process.env.VERCEL_ENV === 'production' && process.env.VERCEL_GIT_COMMIT_REF === 'main'
  ? 'live.mjs' : 'sample.mjs', 'dist/client.mjs')
