// Writes latest.yml beside the installer, in the format electron-builder writes, so the app's
// updater can read it. Usage: node scripts/make-latest.mjs dist/VibeThing-<version>-setup.exe
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function latestYml(installer) {
  const name = path.basename(installer)
  const match = /^VibeThing-(.+)-setup\.exe$/.exec(name)
  if (!match) throw new Error(`Not an installer name: ${name}`)
  const version = match[1]
  const bytes = readFileSync(installer)
  const sha512 = createHash('sha512').update(bytes).digest('base64')
  const size = statSync(installer).size
  return [
    `version: ${version}`,
    'files:',
    `  - url: ${name}`,
    `    sha512: ${sha512}`,
    `    size: ${size}`,
    `path: ${name}`,
    `sha512: ${sha512}`,
    `releaseDate: '${new Date().toISOString()}'`,
    ''
  ].join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const installer = process.argv[2]
  if (!installer) {
    console.error('usage: node scripts/make-latest.mjs dist/VibeThing-<version>-setup.exe')
    process.exit(2)
  }
  const out = path.join(path.dirname(installer), 'latest.yml')
  writeFileSync(out, latestYml(installer))
  console.log(`wrote ${out}`)
}
