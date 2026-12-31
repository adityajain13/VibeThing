import fs from 'fs'
import os from 'os'
import path from 'path'
import { expect, it } from 'vitest'

import { minecraftIcon } from '../src/main/features/minecraft'

it('finds the icon of the newest version next to the Java the launcher brought along', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-mc-'))
  const assets = path.join(root, 'meta', 'assets')
  const add = (index: string, name: string, hash: string, data: string | null) => {
    fs.mkdirSync(path.join(assets, 'indexes'), { recursive: true })
    fs.writeFileSync(path.join(assets, 'indexes', index), JSON.stringify({ objects: { [name]: { hash } } }))
    if (data === null) return
    fs.mkdirSync(path.join(assets, 'objects', hash.slice(0, 2)), { recursive: true })
    fs.writeFileSync(path.join(assets, 'objects', hash.slice(0, 2), hash), data)
  }
  const java = path.join(root, 'meta', 'java_versions', 'zulu25', 'bin', 'javaw.exe')
  add('5.json', 'icons/icon_256x256.png', 'a'.repeat(40), 'old')
  add('27.json', 'icons/icon_256x256.png', 'b'.repeat(40), 'new')
  expect((await minecraftIcon(java))?.toString()).toBe('new')
  // listed but not downloaded, and a broken index: fall back to what is there
  add('30.json', 'icons/icon_256x256.png', 'c'.repeat(40), null)
  fs.writeFileSync(path.join(assets, 'indexes', '31.json'), '{')
  expect((await minecraftIcon(java))?.toString()).toBe('new')
})
