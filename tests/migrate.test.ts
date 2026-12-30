import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ root: '', appData: '', target: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'appData' ? env.appData : env.target),
    getName: () => 'VibeThing',
    getAppPath: () => env.root
  },
  dialog: {},
  BrowserWindow: { getFocusedWindow: () => null }
}))

import { migrateFromGlanceThing } from '../src/main/features/migrate'

const source = () => path.join(env.appData, 'GlanceThing')
const readTarget = () => JSON.parse(fs.readFileSync(path.join(env.target, 'storage.json'), 'utf8'))

beforeEach(() => {
  env.root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-migrate-'))
  env.appData = path.join(env.root, 'appdata')
  env.target = path.join(env.appData, 'VibeThing')
  fs.mkdirSync(path.join(source(), 'shortcuts'), { recursive: true })
  fs.mkdirSync(path.join(source(), 'screensaver'), { recursive: true })
  fs.writeFileSync(
    path.join(source(), 'storage.json'),
    JSON.stringify({
      brightness: 40,
      macros: [{ id: 'm1' }],
      socketPassword: 'encrypted-with-glancething-key',
      'playbackConfig.spotify': 'encrypted-login',
      installedClientVersion: '0.0.25'
    })
  )
  fs.writeFileSync(path.join(source(), 'shortcuts', 'a.png'), 'icon')
  fs.writeFileSync(path.join(source(), 'screensaver', 'image.png'), 'screen')
})

afterEach(() => {
  fs.rmSync(env.root, { recursive: true, force: true })
})

describe('migrateFromGlanceThing', () => {
  it('copies settings but not secrets or the installed client version', () => {
    migrateFromGlanceThing()
    const copied = readTarget()
    expect(copied).toEqual({ brightness: 40, macros: [{ id: 'm1' }] })
  })

  it('copies shortcut icons and the screensaver image', () => {
    migrateFromGlanceThing()
    expect(fs.readFileSync(path.join(env.target, 'shortcuts', 'a.png'), 'utf8')).toBe('icon')
    expect(fs.readFileSync(path.join(env.target, 'screensaver', 'image.png'), 'utf8')).toBe('screen')
  })

  it('copies rather than moves, leaving the GlanceThing folder as it was', () => {
    migrateFromGlanceThing()
    const original = JSON.parse(fs.readFileSync(path.join(source(), 'storage.json'), 'utf8'))
    expect(original.socketPassword).toBe('encrypted-with-glancething-key')
    expect(fs.existsSync(path.join(source(), 'shortcuts', 'a.png'))).toBe(true)
  })

  it('does nothing when VibeThing already has settings', () => {
    fs.mkdirSync(env.target, { recursive: true })
    fs.writeFileSync(path.join(env.target, 'storage.json'), JSON.stringify({ brightness: 99 }))
    migrateFromGlanceThing()
    expect(readTarget()).toEqual({ brightness: 99 })
    expect(fs.existsSync(path.join(env.target, 'shortcuts'))).toBe(false)
  })

  it('does nothing when there is no GlanceThing folder', () => {
    fs.rmSync(source(), { recursive: true, force: true })
    migrateFromGlanceThing()
    expect(fs.existsSync(path.join(env.target, 'storage.json'))).toBe(false)
  })
})
