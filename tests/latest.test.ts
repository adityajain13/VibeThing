import { createHash } from 'crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { createRequire } from 'module'

// electron-updater's own parser reads the file, so the feed is checked the way the app reads it
const require = createRequire(import.meta.url)
const { parseUpdateInfo } = require('electron-updater/out/providers/Provider.js') as {
  parseUpdateInfo: (raw: string, file: string, url: string) => Record<string, unknown>
}
const { latestYml } = require('../scripts/make-latest.mjs') as { latestYml: (file: string) => string }

describe('latest.yml', () => {
  it('is what electron-updater reads: version, file, size and checksum', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'vibething-latest-'))
    try {
      const installer = path.join(dir, 'VibeThing-0.0.35-setup.exe')
      const bytes = Buffer.from('not really an installer, but the same bytes every time')
      writeFileSync(installer, bytes)
      const sha512 = createHash('sha512').update(bytes).digest('base64')

      const info = parseUpdateInfo(latestYml(installer), 'latest.yml', 'https://example.invalid/latest.yml') as {
        version: string
        path: string
        sha512: string
        releaseDate: string
        files: { url: string; sha512: string; size: number }[]
      }
      expect(info.version).toBe('0.0.35')
      expect(info.path).toBe('VibeThing-0.0.35-setup.exe')
      expect(info.sha512).toBe(sha512)
      expect(info.files).toEqual([{ url: 'VibeThing-0.0.35-setup.exe', sha512, size: bytes.length }])
      expect(Number.isNaN(Date.parse(info.releaseDate))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('refuses a file that is not named like an installer', () => {
    expect(() => latestYml('/tmp/VibeThing-0.0.35.zip')).toThrow(/Not an installer name/)
  })
})
