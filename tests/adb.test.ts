import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => env.userData, isPackaged: false, getAppPath: () => '/unused', getVersion: () => '0.0.35' },
  safeStorage: { isEncryptionAvailable: () => false },
  dialog: {}
}))

vi.mock('axios', () => {
  const instance = () => ({
    get: vi.fn(),
    post: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } }
  })
  return { default: { get: vi.fn(), create: instance } }
})

import axios from 'axios'
import { parseBrightness, parseDevices, parseHealth, toRawBrightness } from '../src/main/device/carthing.js'

const originalPath = process.env.PATH

beforeEach(() => {
  env.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-adb-test-'))
  vi.resetModules()
  vi.mocked(axios.get).mockReset()
})

afterEach(() => {
  process.env.PATH = originalPath
})

describe('adb lookup', () => {
  // the stand-in adb is a shell script; on Windows the release build runs the real adb
  it.skipIf(process.platform === 'win32')('uses a system adb that runs', async () => {
    const bin = path.join(env.userData, 'bin')
    fs.mkdirSync(bin)
    const script = path.join(bin, 'adb')
    fs.writeFileSync(script, '#!/bin/sh\necho "Android Debug Bridge version 1"\n')
    fs.chmodSync(script, 0o755)
    process.env.PATH = `${bin}${path.delimiter}${originalPath ?? ''}`
    const { adbPath } = await import('../src/main/device/adb.js')
    await expect(adbPath()).resolves.toBe('adb')
  })

  it('downloads once for concurrent callers and retries after a failure', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-empty-path-'))
    process.env.PATH = empty
    vi.mocked(axios.get).mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error('offline')), 10))
    )
    const { adbPath } = await import('../src/main/device/adb.js')

    const results = await Promise.allSettled([adbPath(), adbPath(), adbPath()])
    for (const r of results) {
      expect(r.status).toBe('rejected')
      expect((r as PromiseRejectedResult).reason.message).toBe('adb_download_failed')
    }
    expect(axios.get).toHaveBeenCalledTimes(1)

    await expect(adbPath()).rejects.toThrow('adb_download_failed')
    expect(axios.get).toHaveBeenCalledTimes(2)
  })
})

describe('CarThing parsers', () => {
  it('reads serials and states from adb devices output', () => {
    const out = 'List of devices attached\nABC123\tdevice\nXYZ\toffline\n\n'
    expect(parseDevices(out)).toEqual([
      { serial: 'ABC123', state: 'device' },
      { serial: 'XYZ', state: 'offline' }
    ])
    expect(parseDevices('List of devices attached\n')).toEqual([])
  })

  it('maps the inverted backlight value to 0..1 and back', () => {
    expect(parseBrightness('255')).toBe(0)
    expect(parseBrightness('0')).toBe(1)
    expect(parseBrightness('nope')).toBeNull()
    expect(toRawBrightness(1)).toBe(0)
    expect(toRawBrightness(0)).toBe(255)
    expect(toRawBrightness(0.5)).toBe(127)
  })

  it('parses uptime and memory from /proc', () => {
    const meminfo = 'MemTotal:       229376 kB\nMemFree:        10000 kB\nMemAvailable:   102400 kB\n'
    expect(parseHealth('12345.67 9999.00\n', meminfo)).toEqual({
      uptimeSec: 12345,
      memTotalMb: 224,
      memAvailableMb: 100
    })
    expect(parseHealth('', '')).toEqual({ uptimeSec: null, memTotalMb: null, memAvailableMb: null })
  })
})
