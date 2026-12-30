import os from 'os'
import path from 'path'
import WebSocket from 'ws'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ root: '' }))
const settings = vi.hoisted(() => new Map<string, unknown>())
const secrets = vi.hoisted(() => new Map<string, string>())

vi.mock('electron', () => ({
  app: {
    getPath: () => env.root,
    getVersion: () => '0.0.0-test',
    getAppPath: () => env.root,
    isPackaged: false
  },
  dialog: {},
  nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
  Notification: { isSupported: () => false },
  shell: { openExternal: () => undefined },
  safeStorage: { isEncryptionAvailable: () => false }
}))

vi.mock('../src/main/core/store.js', () => ({
  get: (key: string) => (settings.has(key) ? settings.get(key) : null),
  set: (key: string, value: unknown) => (value === undefined ? settings.delete(key) : settings.set(key, value)),
  getSecret: (key: string) => secrets.get(key) ?? null,
  setSecret: (key: string, value: string) => secrets.set(key, value),
  onChange: () => () => undefined,
  load: () => undefined
}))

vi.mock('../src/main/device/carthing.js', () => ({
  carThing: {
    brightness: { setAuto: vi.fn(async () => undefined), fade: vi.fn(async () => undefined) },
    reboot: vi.fn(async () => undefined),
    restore: vi.fn(async () => undefined),
    install: vi.fn(async () => undefined)
  }
}))

vi.mock('../src/main/media/manager.js', () => ({
  parseSource: () => 'none',
  media: {
    on: () => undefined,
    use: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    current: vi.fn(async () => null),
    command: vi.fn(async () => undefined),
    image: vi.fn(async () => null),
    queue: vi.fn(async () => [])
  }
}))

import { on } from '../src/main/server/routes'
import { server } from '../src/main/server/server'

type Msg = { type: string; action?: string; data?: unknown }

/** A real WebSocket client that records every message it gets */
function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`)
  const inbox: Msg[] = []
  const waiters: Array<() => void> = []
  ws.on('message', raw => {
    inbox.push(JSON.parse(raw.toString()))
    waiters.splice(0).forEach(w => w())
  })
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve())
    ws.once('error', reject)
  })
  /** Resolves with the first message matching `pred`, or rejects after 2 s */
  const next = (pred: (m: Msg) => boolean = () => true) =>
    new Promise<Msg>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for a message')), 2000)
      const check = () => {
        const i = inbox.findIndex(pred)
        if (i >= 0) {
          clearTimeout(timer)
          resolve(inbox.splice(i, 1)[0])
          return true
        }
        return false
      }
      if (check()) return
      const retry = () => {
        if (check()) return
        waiters.push(retry)
      }
      waiters.push(retry)
    })
  const close = () =>
    new Promise<void>(resolve => {
      if (ws.readyState === WebSocket.CLOSED) return resolve()
      ws.once('close', () => resolve())
      ws.close()
    })
  return { ws, inbox, opened, next, send: (m: Msg) => ws.send(JSON.stringify(m)), close }
}

beforeAll(() => {
  env.root = path.join(os.tmpdir(), `vibething-server-${process.pid}`)
})

afterEach(async () => {
  await server.stop()
})

afterAll(async () => {
  await server.stop()
})

describe('server', () => {
  it('listens on this PC and reports its port', async () => {
    await server.start()
    const info = server.info()
    expect(info.running).toBe(true)
    expect(info.port).toBeGreaterThan(0)
  })

  it('refuses every message until the password is given', async () => {
    await server.start()
    const c = connect(server.info().port!)
    await c.opened
    c.send({ type: 'ping' })
    expect(await c.next(m => m.type === 'error')).toEqual({ type: 'error', data: 'Unauthorized' })
    await c.close()
  })

  it('refuses a wrong password and accepts the right one', async () => {
    await server.start()
    const c = connect(server.info().port!)
    await c.opened
    c.send({ type: 'auth', data: 'not-the-password' })
    expect(await c.next()).toEqual({ type: 'error', data: 'Unauthorized' })

    c.send({ type: 'auth', data: server.password() })
    expect(await c.next()).toEqual({ type: 'auth', data: 'Authenticated' })

    c.send({ type: 'ping' })
    expect(await c.next(m => m.type === 'pong')).toEqual({ type: 'pong', data: 'pong' })
    await c.close()
  })

  it('keeps the connection when a handler throws', async () => {
    on('test-boom', () => {
      throw new Error('boom')
    })
    await server.start()
    const c = connect(server.info().port!)
    await c.opened
    c.send({ type: 'auth', data: server.password() })
    await c.next()

    c.send({ type: 'test-boom' })
    c.send({ type: 'ping' })
    expect(await c.next(m => m.type === 'pong')).toEqual({ type: 'pong', data: 'pong' })
    await c.close()
  })

  it('broadcasts only to signed-in clients', async () => {
    await server.start()
    const port = server.info().port!
    const signedIn = connect(port)
    const stranger = connect(port)
    await Promise.all([signedIn.opened, stranger.opened])

    signedIn.send({ type: 'auth', data: server.password() })
    await signedIn.next()

    server.broadcast('hello', 42)
    expect(await signedIn.next(m => m.type === 'hello')).toEqual({ type: 'hello', data: 42 })
    await new Promise(r => setTimeout(r, 100))
    expect(stranger.inbox.some(m => m.type === 'hello')).toBe(false)
    await Promise.all([signedIn.close(), stranger.close()])
  })

  it('reports status to listeners on start and stop', async () => {
    const seen: boolean[] = []
    const off = server.onStatus(info => seen.push(info.running))
    await server.start()
    await server.stop()
    off()
    expect(seen).toEqual([true, false])
  })

  it('does nothing when started twice', async () => {
    await server.start()
    const port = server.info().port
    await server.start()
    expect(server.info().port).toBe(port)
  })
})
