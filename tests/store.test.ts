import fs from 'fs'
import os from 'os'
import path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: {
    getPath: () => env.userData,
    isPackaged: false,
    getAppPath: () => '/unused',
    getVersion: () => '0.0.35'
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`enc:${text}`, 'utf8'),
    decryptString: (buf: Buffer) => {
      const text = buf.toString('utf8')
      if (!text.startsWith('enc:')) throw new Error('cannot decrypt')
      return text.slice(4)
    }
  }
}))

import * as store from '../src/main/core/store.js'

const fileOf = (): string => path.join(env.userData, 'storage.json')

beforeEach(() => {
  env.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-store-'))
  store.load()
})

describe('store', () => {
  it('returns null for a missing key and an empty store when there is no file', () => {
    expect(store.get('nothing')).toBeNull()
  })

  it('saves to storage.json and reads back after a reload', () => {
    store.set('brightness', 0.7)
    expect(JSON.parse(fs.readFileSync(fileOf(), 'utf8'))).toEqual({ brightness: 0.7 })
    store.load()
    expect(store.get<number>('brightness')).toBe(0.7)
  })

  it('keeps a copy of unreadable JSON and starts empty', () => {
    fs.writeFileSync(fileOf(), '{ not json')
    store.load()
    expect(store.get('anything')).toBeNull()
    expect(fs.existsSync(path.join(env.userData, 'storage.broken.json'))).toBe(true)
  })

  it('stores secrets encrypted and returns them decrypted', () => {
    store.setSecret('socketPassword', 'hunter2')
    const raw = JSON.parse(fs.readFileSync(fileOf(), 'utf8')) as Record<string, string>
    expect(raw.socketPassword).not.toContain('hunter2')
    expect(store.getSecret('socketPassword')).toBe('hunter2')
  })

  it('removes a secret that cannot be decrypted and returns null', () => {
    store.set('vlcPassword', 'not-hex-ciphertext')
    expect(store.getSecret('vlcPassword')).toBeNull()
    expect(store.get('vlcPassword')).toBeNull()
  })

  it('calls listeners on change, stops after unsubscribe, and survives a throwing listener', async () => {
    const seen: unknown[] = []
    const off = store.onChange('devMode', value => {
      seen.push(value)
    })
    store.onChange('devMode', () => {
      throw new Error('boom')
    })
    store.set('devMode', true)
    off()
    store.set('devMode', false)
    expect(seen).toEqual([true])
    await Promise.resolve()
  })
})
