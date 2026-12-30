import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ root: '' }))
const store = vi.hoisted(() => new Map<string, unknown>())
const dialog = vi.hoisted(() => ({ save: vi.fn(), open: vi.fn() }))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'documents' ? `${env.root}/docs` : `${env.root}/userData`),
    getVersion: () => '0.0.0-test',
    getName: () => 'VibeThing',
    getAppPath: () => env.root
  },
  dialog: { showSaveDialog: dialog.save, showOpenDialog: dialog.open },
  BrowserWindow: { getFocusedWindow: () => null }
}))

vi.mock('../src/main/core/store.js', () => ({
  get: (key: string) => (store.has(key) ? store.get(key) : null),
  set: (key: string, value: unknown) => store.set(key, value)
}))

import { exportSettings, importSettings } from '../src/main/features/backup'

const userData = () => path.join(env.root, 'userData')
const exportFile = () => path.join(env.root, 'export.json')

function writeBackup(body: unknown) {
  fs.writeFileSync(exportFile(), typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
  dialog.open.mockResolvedValue({ canceled: false, filePaths: [exportFile()] })
}

// one folder for the whole file: the logger keeps the first log path it is given
beforeAll(() => {
  env.root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-backup-'))
  fs.mkdirSync(userData(), { recursive: true })
})

afterAll(() => {
  fs.rmSync(env.root, { recursive: true, force: true })
})

beforeEach(() => {
  store.clear()
  fs.rmSync(exportFile(), { force: true })
  fs.rmSync(path.join(userData(), 'shortcuts'), { recursive: true, force: true })
  fs.rmSync(path.join(userData(), 'screensaver'), { recursive: true, force: true })
  dialog.save.mockReset().mockResolvedValue({ canceled: false, filePath: exportFile() })
  dialog.open.mockReset()
})

describe('exportSettings', () => {
  it('never writes secrets (socketPassword, playbackConfig.*) into the file', async () => {
    store.set('socketPassword', 'hunter2-secret')
    store.set('playbackConfig.spotify', { refreshToken: 'tok-secret' })
    store.set('macros', [{ id: 'm1', name: 'Mute' }])
    store.set('brightness', 60)

    const res = await exportSettings()
    expect(res).toMatchObject({ ok: true, count: 2 })

    const text = fs.readFileSync(exportFile(), 'utf8')
    expect(text).not.toContain('hunter2-secret')
    expect(text).not.toContain('tok-secret')
    const backup = JSON.parse(text)
    expect(backup.settings).toEqual({ macros: [{ id: 'm1', name: 'Mute' }], brightness: 60 })
    expect(backup.settings).not.toHaveProperty('socketPassword')
  })

  it('reports a cancelled save without writing anything', async () => {
    dialog.save.mockResolvedValue({ canceled: true })
    expect(await exportSettings()).toEqual({ ok: false, canceled: true })
    expect(fs.existsSync(exportFile())).toBe(false)
  })
})

describe('importSettings', () => {
  it('ignores keys it does not know and secret keys in the file', async () => {
    writeBackup({
      format: 'glancething-custom-settings',
      version: 1,
      settings: {
        brightness: 30,
        socketPassword: 'from-file',
        'playbackConfig.spotify': { refreshToken: 'x' },
        notARealSetting: true
      },
      shortcutImages: {},
      screensaverImage: null
    })

    const res = await importSettings()
    expect(res).toEqual({ ok: true, count: 1 })
    expect(store.get('brightness')).toBe(30)
    expect(store.has('socketPassword')).toBe(false)
    expect(store.has('playbackConfig.spotify')).toBe(false)
    expect(store.has('notARealSetting')).toBe(false)
  })

  it('marks new exports as VibeThing settings', async () => {
    writeBackup({ format: 'vibething-settings', version: 1, settings: { brightness: 0.4 } })
    expect(await importSettings()).toMatchObject({ ok: true, count: 1 })
  })

  it('rejects a file with the wrong format id and changes nothing', async () => {
    store.set('brightness', 10)
    writeBackup({ format: 'some-other-app', version: 1, settings: { brightness: 99 } })

    const res = await importSettings()
    expect(res.ok).toBe(false)
    expect(store.get('brightness')).toBe(10)
  })

  it('rejects a file that is not JSON', async () => {
    writeBackup('{ not json')
    expect(await importSettings()).toEqual({ ok: false, error: expect.any(String) })
  })

  it('round-trips settings, shortcut icons and the screensaver image', async () => {
    store.set('macros', [{ id: 'm1' }])
    store.set('shortcuts', [{ id: 'abc-1' }])
    store.set('calendars', [{ url: 'https://example.com/cal.ics', name: 'Home' }])
    store.set('gameIgnore', 'Foo, Bar')
    fs.mkdirSync(path.join(userData(), 'shortcuts'), { recursive: true })
    fs.mkdirSync(path.join(userData(), 'screensaver'), { recursive: true })
    const icon = Buffer.from([137, 80, 78, 71, 1, 2, 3])
    const screen = Buffer.from([9, 8, 7, 6])
    fs.writeFileSync(path.join(userData(), 'shortcuts', 'abc-1.png'), icon)
    fs.writeFileSync(path.join(userData(), 'screensaver', 'image.png'), screen)

    expect(await exportSettings()).toMatchObject({ ok: true })
    const before = new Map(store)

    store.clear()
    fs.rmSync(path.join(userData(), 'shortcuts'), { recursive: true, force: true })
    fs.rmSync(path.join(userData(), 'screensaver'), { recursive: true, force: true })

    writeBackup(JSON.parse(fs.readFileSync(exportFile(), 'utf8')))
    expect(await importSettings()).toEqual({ ok: true, count: 4 })
    expect(new Map(store)).toEqual(before)
    expect(fs.readFileSync(path.join(userData(), 'shortcuts', 'abc-1.png'))).toEqual(icon)
    expect(fs.readFileSync(path.join(userData(), 'screensaver', 'image.png'))).toEqual(screen)
  })
})
