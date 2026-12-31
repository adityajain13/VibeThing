import fs from 'fs'
import os from 'os'
import path from 'path'
import WebSocket from 'ws'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const env = vi.hoisted(() => ({ root: '' }))
const store = vi.hoisted(() => new Map<string, unknown>())

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'temp' ? `${env.root}/temp` : `${env.root}/userData`),
    getVersion: () => '0.0.0-test',
    getName: () => 'VibeThing',
    getAppPath: () => env.root
  },
  dialog: {},
  BrowserWindow: { getFocusedWindow: () => null },
  safeStorage: {}
}))

vi.mock('../src/main/core/store.js', () => ({
  get: (key: string) => (store.has(key) ? store.get(key) : null),
  set: (key: string, value: unknown) => store.set(key, value)
}))

import {
  clearUnread,
  notificationsProvider,
  unreadProvider,
  sendTestNotification,
  testNotificationAccess
} from '../src/main/features/widgets/notifications'
import { registerProvider, setSubscriptions } from '../src/main/server/topics'

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')
const realLocal = process.env.LOCALAPPDATA

// one folder for the whole file: the logger keeps the first log path it is given
beforeAll(() => {
  Object.defineProperty(process, 'platform', {
    value: 'win32',
    configurable: true
  })
  registerProvider(notificationsProvider)
  registerProvider(unreadProvider)
  env.root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-notif-'))
  fs.mkdirSync(path.join(env.root, 'userData'), { recursive: true })
})

afterAll(() => {
  if (realPlatform) Object.defineProperty(process, 'platform', realPlatform)
  process.env.LOCALAPPDATA = realLocal
  fs.rmSync(env.root, { recursive: true, force: true })
})

/** 2026-12-29 12:00 UTC as a FILETIME (100 ns ticks since 1601), as Windows stores it */
const BASE = (BigInt(Date.UTC(2026, 11, 29, 12, 0, 0)) + 11644473600000n) * 10000n
const arrival = (seconds: number) => (BASE + BigInt(seconds) * 10_000_000n).toString()

const GOOGLE = (title: string, body: string) =>
  `<toast><visual><binding template="ToastGeneric"><text>${title}</text><text>${body}</text>` +
  `<text placement="attribution">via messages.google.com</text></binding></visual></toast>`
const WHATSAPP = (title: string) =>
  `<toast><visual><binding template="ToastGeneric"><text>${title}</text><text>Not for the filter</text>` +
  `<text placement="attribution">via WhatsApp</text></binding></visual></toast>`

function fakeClient() {
  const sent: { type: string; data: Record<string, unknown> }[] = []
  const closers: (() => void)[] = []
  const ws = {
    authenticated: true,
    readyState: WebSocket.OPEN,
    subscriptions: undefined as Set<string> | undefined,
    send: (raw: string) => sent.push(JSON.parse(raw)),
    once: (event: string, fn: () => void) => {
      if (event === 'close') closers.push(fn)
    }
  }
  return { ws, sent, close: () => closers.forEach(fn => fn()) }
}

type Db = DatabaseSync
let db: Db
let nextOrder = 1
let client: ReturnType<typeof fakeClient> | null = null

function createDb(): Db {
  const dir = path.join(process.env.LOCALAPPDATA!, 'Microsoft', 'Windows', 'Notifications')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'wpndatabase.db')
  const conn = new DatabaseSync(file)
  conn.exec(`
    CREATE TABLE NotificationHandler (RecordId INTEGER PRIMARY KEY, PrimaryId TEXT);
    CREATE TABLE Notification (
      "Order" INTEGER PRIMARY KEY, Id INTEGER, HandlerId INTEGER, Type TEXT,
      Payload BLOB, ArrivalTime INTEGER, Tag TEXT, "Group" TEXT
    );
    INSERT INTO NotificationHandler (RecordId, PrimaryId) VALUES
      (1, 'Microsoft.MessagesForWeb'), (2, '308046B0AF4A39CB'), (3, 'Microsoft.WhatsApp_8wekyb3d8bbwe!App');
  `)
  return conn
}

function addToast(order: number, xml: string, seconds: number, handlerId = 1, asBytes = false) {
  const payload = asBytes ? Buffer.from(xml, 'utf16le') : xml
  db.prepare(
    'INSERT INTO Notification ("Order", Id, HandlerId, Type, Payload, ArrivalTime, Tag, "Group") VALUES (?,?,?,?,?,?,?,?)'
  ).run(order, order, handlerId, 'toast', payload, BigInt(arrival(seconds)), 'tag', 'group')
}

/** A new toast with the next Order */
function addNew(xml: string, handlerId = 1, asBytes = false) {
  const order = nextOrder++
  addToast(order, xml, order, handlerId, asBytes)
  return order
}

async function tick(ms = 2000) {
  await vi.advanceTimersByTimeAsync(ms)
}

async function subscribe() {
  client = fakeClient()
  await setSubscriptions(client.ws as never, ['notifications'])
  return client
}

beforeEach(() => {
  process.env.LOCALAPPDATA = path.join(env.root, 'local')
  fs.rmSync(process.env.LOCALAPPDATA, { recursive: true, force: true })
  store.clear()
  store.set('notificationFilter', 'messages.google.com')
  db = createDb()
  nextOrder = 1
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
})

afterEach(async () => {
  client?.close()
  client = null
  // the close handler stops providers that nobody is subscribed to any more
  await Promise.resolve()
  vi.useRealTimers()
  db.close()
})

describe('notifications provider', () => {
  it('treats the first read as a baseline and replays nothing', async () => {
    addNew(GOOGLE('Old', 'from before'))
    addNew(GOOGLE('Older', 'also before'))
    const c = await subscribe()
    await tick(4000)
    expect(c.sent).toEqual([])
  })

  it('publishes a new matching toast after the baseline', async () => {
    const c = await subscribe()
    addNew(GOOGLE('Alex', 'Are you free tonight?'))
    await tick()
    expect(c.sent).toHaveLength(1)
    expect(c.sent[0]).toMatchObject({
      type: 'notifications',
      data: {
        title: 'Alex',
        body: 'Are you free tonight?',
        source: 'messages.google.com'
      }
    })
    expect(typeof c.sent[0].data.id).toBe('number')
  })

  it('never reports the same toast twice', async () => {
    const c = await subscribe()
    addNew(GOOGLE('Alex', 'Hi'))
    await tick()
    await tick()
    await tick()
    expect(c.sent).toHaveLength(1)
  })

  it('skips toasts that do not match the filter', async () => {
    const c = await subscribe()
    addNew(WHATSAPP('Sam'), 3)
    await tick()
    expect(c.sent).toEqual([])
    addNew(GOOGLE('Alex', 'Hi'))
    await tick()
    expect(c.sent.map(m => m.data.title)).toEqual(['Alex'])
  })

  it('reads the filter again on each poll', async () => {
    const c = await subscribe()
    store.set('notificationFilter', '')
    addNew(WHATSAPP('Sam'), 3)
    await tick()
    expect(c.sent.map(m => m.data.title)).toEqual(['Sam'])
  })

  it('publishes at most the newest 3 per poll, oldest first, with increasing ids', async () => {
    const c = await subscribe()
    for (let i = 1; i <= 5; i++) addNew(GOOGLE(`M${i}`, 'body'))
    await tick()
    expect(c.sent.map(m => m.data.title)).toEqual(['M3', 'M4', 'M5'])
    const ids = c.sent.map(m => m.data.id as number)
    expect(ids[1]).toBeGreaterThan(ids[0])
    expect(ids[2]).toBeGreaterThan(ids[1])
  })

  it('reports a new toast that reuses the Order of a dismissed one', async () => {
    addToast(10, GOOGLE('Old', 'before'), 10)
    const c = await subscribe()
    // the toast with Order 10 is dismissed, then a new one takes Order 10
    db.prepare('DELETE FROM Notification WHERE "Order" = 10').run()
    addToast(10, GOOGLE('Reused', 'after'), 500)
    await tick()
    expect(c.sent.map(m => m.data.title)).toEqual(['Reused'])
  })

  it('reads UTF-16LE payloads stored as blobs', async () => {
    const c = await subscribe()
    addNew(GOOGLE('Wide', 'text'), 1, true)
    await tick()
    expect(c.sent.map(m => m.data.title)).toEqual(['Wide'])
  })

  it('stops polling when nobody is subscribed any more', async () => {
    const c = await subscribe()
    c.close()
    client = null
    await Promise.resolve()
    addNew(GOOGLE('Late', 'after unsubscribe'))
    await tick()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('unread provider', () => {
  const last = (c: ReturnType<typeof fakeClient>) => c.sent.filter(m => m.type === 'unread').at(-1)?.data

  it('tells who is waiting, right from the start, and forgets them when read', async () => {
    addNew(GOOGLE('Bob', 'hi'))
    addNew(WHATSAPP('Sam'), 3)
    client = fakeClient()
    await setSubscriptions(client.ws as never, ['unread'])
    expect(last(client)).toEqual({ count: 1, senders: ['Bob'] })
    addNew(GOOGLE('Alex', 'hey'))
    await tick()
    expect(last(client)).toEqual({ count: 2, senders: ['Alex', 'Bob'] })
    db.exec('DELETE FROM Notification')
    await tick(4000)
    expect(last(client)).toEqual({ count: 0, senders: [] })
  })

  it('a tap clears it, and only something new brings it back', async () => {
    addNew(GOOGLE('Bob', 'hi'))
    client = fakeClient()
    await setSubscriptions(client.ws as never, ['unread'])
    clearUnread()
    await tick(4000)
    expect(last(client)).toEqual({ count: 0, senders: [] })
    addNew(GOOGLE('Bob', 'still there?'))
    await tick()
    expect(last(client)).toEqual({ count: 1, senders: ['Bob'] })
    clearUnread()
  })
})

describe('testNotificationAccess', () => {
  it('lists the 8 newest toasts newest first, with no bodies', () => {
    for (let i = 1; i <= 10; i++) addNew(GOOGLE(`Secret title ${i}`, `Secret body ${i}`), i % 2 ? 1 : 2)
    const res = testNotificationAccess()
    expect(res.ok).toBe(true)
    expect(res.recent).toHaveLength(8)
    expect(res.recent![0].at).toBe('2026-12-29T12:00:10.000Z')
    expect(res.recent![7].at).toBe('2026-12-29T12:00:03.000Z')
    expect(res.recent![0]).toMatchObject({
      title: 'Secret title 10',
      app: 'Firefox',
      source: 'messages.google.com',
      at: '2026-12-29T12:00:10.000Z',
      matches: true
    })
    expect(JSON.stringify(res)).not.toContain('Secret body')
  })

  it('shows whether each toast passes the filter, and names apps', () => {
    addNew(WHATSAPP('Sam'), 3)
    addNew(GOOGLE('Alex', 'hi'), 1)
    const res = testNotificationAccess()
    expect(res.recent!.map(r => [r.app, r.matches])).toEqual([
      ['Microsoft.MessagesForWeb', true],
      ['App', false]
    ])
  })

  it('can match by the name of the app when the website is not mentioned', () => {
    store.set('notificationFilter', 'messages.google.com, firefox')
    addNew('<toast><visual><binding template="ToastText03"><text id="1">Bob</text></binding></visual></toast>', 2)
    expect(testNotificationAccess().recent![0]).toMatchObject({
      app: 'Firefox',
      source: '',
      matches: true
    })
  })

  it('describes a toast without anything personal in it', () => {
    addNew(
      '<toast launch="program&#10;firefox&#10;profile&#10;C:\\Users\\Aditya\\AppData\\x&#10;action&#10;{&quot;origin&quot;:&quot;https://messages.google.com&quot;}">' +
        '<visual><binding template="ToastImageAndText04"><image src="file:///C:/Users/Aditya/a.png"/><text id="1">Bob Smith</text><text id="2">dinner?</text></binding></visual></toast>',
      2
    )
    const { details } = testNotificationAccess().recent![0]
    expect(details).toContain('https://messages.google.com')
    expect(details).toContain('texts: 9, 7 characters')
    expect(details).not.toMatch(/Aditya|Bob|dinner|Users/)
  })

  it('returns an empty list when there are no toasts', () => {
    expect(testNotificationAccess()).toEqual({ ok: true, recent: [] })
  })

  it('reports an error when the database is missing', () => {
    db.close()
    fs.rmSync(path.join(process.env.LOCALAPPDATA!, 'Microsoft'), {
      recursive: true,
      force: true
    })
    const res = testNotificationAccess()
    expect(res.ok).toBe(false)
    expect(res.error).toEqual(expect.any(String))
    db = createDb()
  })
})

describe('sendTestNotification', () => {
  it('returns false and sends nothing when no CarThing is subscribed', () => {
    expect(sendTestNotification()).toBe(false)
  })

  it('sends a VibeThing test notification to a subscribed client', async () => {
    const c = await subscribe()
    expect(sendTestNotification()).toBe(true)
    expect(c.sent).toHaveLength(1)
    expect(c.sent[0]).toMatchObject({
      type: 'notifications',
      data: {
        title: 'VibeThing',
        body: 'This is a test notification',
        source: 'VibeThing'
      }
    })
  })
})
