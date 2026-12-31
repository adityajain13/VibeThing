import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { app } from 'electron'
import { DatabaseSync } from 'node:sqlite'

import * as store from '../../core/store.js'
import { hasSubscribers, publish, type TopicProvider } from '../../server/topics.js'
import { log, LogLevel } from '../../core/log.js'
import {
  describeToast,
  fileTimeToIso,
  matchesFilter,
  parseToast,
  payloadToText,
  readableApp,
  SeenToasts,
  toastKey
} from './toasts.js'
import { UnreadTracker, type Unread } from './unread.js'

export interface CarThingNotification {
  id: number
  title: string
  body: string
  source: string
  at: number
}

/** One of the newest toasts. The window only shows the title when asked to; the body is never sent. */
export interface RecentToast {
  app: string
  source: string
  at: string
  matches: boolean
  title: string
  /** Its structure without anything personal */
  details: string
}

const POLL_MS = 2000
const MAX_PER_POLL = 3
/** How many of the newest toasts are read on each poll */
const READ_LIMIT = 200
/** How long a test message counts as unread */
const TEST_MS = 15000
const SCOPE = 'Notifications'
const DEFAULT_FILTER = 'messages.google.com'

let seen: SeenToasts | null = null
let timer: NodeJS.Timeout | null = null
/** The popup shows each new message; the unread pill shows who is waiting for an answer */
const wanted = new Set<'popup' | 'unread'>()
const unread = new UnreadTracker()
let lastUnread = ''
let testing: NodeJS.Timeout | null = null
let warned = false
// ids must be unique and increasing for the client; starting from the clock keeps them so across restarts
let nextId = Date.now()

function nextNotificationId() {
  return nextId++
}

function warnOnce(err: unknown) {
  if (warned) return
  warned = true
  log(`Couldn't read Windows notifications: ${(err as Error).message}`, SCOPE, LogLevel.WARN)
}

function dbPath() {
  return path.join(
    process.env.LOCALAPPDATA ?? '',
    'Microsoft',
    'Windows',
    'Notifications',
    'wpndatabase.db'
  )
}

function copyDir() {
  return path.join(app.getPath('temp'), 'vibething-wpn')
}

/**
 * Windows keeps wpndatabase.db open, so the database (and its WAL file)
 * is copied first and only the copy is opened.
 */
function openCopy(db: Buffer, wal: Buffer | null): DatabaseSync {
  const dir = copyDir()
  fs.mkdirSync(dir, { recursive: true })
  for (const f of ['wpn.db', 'wpn.db-wal', 'wpn.db-shm']) {
    try {
      fs.rmSync(path.join(dir, f), { force: true })
    } catch {
      // ignore, the copy below will overwrite or fail
    }
  }

  const dest = path.join(dir, 'wpn.db')
  fs.writeFileSync(dest, db)
  if (wal) fs.writeFileSync(`${dest}-wal`, wal)

  return new DatabaseSync(dest)
}

interface ToastRow {
  ord: unknown
  arrival: string
  payload: unknown
  app: string | null
}

let lastRead: { hash: string; rows: ToastRow[] } | null = null

/**
 * The newest toasts, oldest first. Order alone can repeat, so rows are keyed later with their arrival time.
 * This runs every few seconds, so nothing is written to disk unless Windows' own files changed.
 */
function readToasts(): ToastRow[] {
  const src = dbPath()
  const file = fs.readFileSync(src)
  const wal = fs.existsSync(`${src}-wal`) ? fs.readFileSync(`${src}-wal`) : null
  const hash = crypto.createHash('sha1').update(file).update('|').update(wal ?? '').digest('hex')
  if (lastRead?.hash === hash) return lastRead.rows

  lastRead = null
  const rows = queryToasts(file, wal)
  lastRead = { hash, rows }
  return rows
}

function queryToasts(file: Buffer, wal: Buffer | null): ToastRow[] {
  const db = openCopy(file, wal)
  try {
    const rows = db
      .prepare(
        `SELECT n."Order" AS ord, CAST(n.ArrivalTime AS TEXT) AS arrival, n.Payload AS payload, h.PrimaryId AS app
         FROM Notification n
         LEFT JOIN NotificationHandler h ON h.RecordId = n.HandlerId
         WHERE lower(n.Type) = 'toast'
         ORDER BY n.ArrivalTime DESC
         LIMIT ${READ_LIMIT}`
      )
      .all() as unknown as ToastRow[]
    return rows.reverse()
  } finally {
    db.close()
  }
}

function currentFilter(): string {
  return String(store.get('notificationFilter') ?? DEFAULT_FILTER)
    .trim()
    .toLowerCase()
}

async function poll() {
  let rows: ToastRow[]
  try {
    rows = readToasts()
    warned = false
  } catch (err) {
    warnOnce(err)
    return
  }

  const items = new Map<string, { xml: string; app: string | null }>()
  const keys: string[] = []
  for (const row of rows) {
    const xml = payloadToText(row.payload) ?? ''
    const key = toastKey({ ord: row.ord, arrival: String(row.arrival), payload: xml })
    keys.push(key)
    items.set(key, { xml, app: row.app })
  }

  if (wanted.has('unread')) updateUnread(items)
  if (wanted.has('popup')) showNew(items, keys)
}

function updateUnread(items: Map<string, { xml: string; app: string | null }>) {
  const filter = currentFilter()
  const present: { key: string; sender: string }[] = []
  for (const [key, { xml, app }] of items) {
    if (!xml || !matchesFilter(xml, app, filter)) continue
    const { title } = parseToast(xml)
    if (title) present.push({ key, sender: title })
  }
  unread.update(present, store.get('unreadClear') === 'tap')
  publishUnread()
}

function currentUnread(): Unread {
  const now = unread.current
  return testing ? { count: now.count + 1, senders: ['VibeThing', ...now.senders] } : now
}

function publishUnread() {
  const now = currentUnread()
  const text = JSON.stringify(now)
  if (text === lastUnread) return
  lastUnread = text
  publish('unread', now)
}

function endTest() {
  if (testing) clearTimeout(testing)
  testing = null
}

/** The pill was tapped: everything so far counts as read */
export function clearUnread() {
  endTest()
  unread.clear()
  publishUnread()
}

function showNew(items: Map<string, { xml: string; app: string | null }>, keys: string[]) {
  // the first successful read is a baseline: whatever is already there is not replayed
  if (!seen) {
    seen = new SeenToasts()
    seen.baseline(keys)
    return
  }

  const fresh = seen.takeNew(keys)
  if (fresh.length === 0) return

  const filter = currentFilter()
  const kept: { title: string; body: string; source: string }[] = []
  for (const key of fresh) {
    const item = items.get(key)
    if (!item || !item.xml) continue
    if (!matchesFilter(item.xml, item.app, filter)) continue

    const { title, body, source } = parseToast(item.xml)
    if (!title && !body) continue
    kept.push({ title, body, source })
  }

  for (const n of kept.slice(-MAX_PER_POLL)) {
    log('Forwarded a notification', SCOPE, LogLevel.DEBUG)
    publish('notifications', { id: nextNotificationId(), ...n, at: Date.now() } satisfies CarThingNotification)
  }
}

async function startFor(use: 'popup' | 'unread') {
  if (process.platform !== 'win32') return
  wanted.add(use)
  if (timer) clearInterval(timer)
  timer = setInterval(poll, POLL_MS)
  await poll()
}

function stopFor(use: 'popup' | 'unread') {
  wanted.delete(use)
  if (wanted.size > 0) return
  if (timer) clearInterval(timer)
  timer = null
}

export const notificationsProvider: TopicProvider = {
  topic: 'notifications',
  start() {
    seen = null
    return startFor('popup')
  },
  stop: () => stopFor('popup'),
  latest: () => null
}

export const unreadProvider: TopicProvider = {
  topic: 'unread',
  start: () => startFor('unread'),
  // what is known is kept, so counts survive the CarThing reconnecting
  stop: () => stopFor('unread'),
  latest: currentUnread
}

/** Sends a made-up notification through the same path as real ones. Returns whether a CarThing is listening. */
export function sendTestNotification(): boolean {
  const n: CarThingNotification = {
    id: nextNotificationId(),
    title: 'VibeThing',
    body: 'This is a test notification',
    source: 'VibeThing',
    at: Date.now()
  }
  publish('notifications', n)
  if (hasSubscribers('unread')) {
    endTest()
    testing = setTimeout(() => {
      testing = null
      publishUnread()
    }, TEST_MS)
    publishUnread()
    return true
  }
  return hasSubscribers('notifications')
}

/** Checks that the Windows notification database can be read, and lists the newest toasts (no bodies) */
export function testNotificationAccess(): { ok: boolean; error?: string; recent?: RecentToast[] } {
  if (process.platform !== 'win32') return { ok: false, error: 'Windows only' }
  let rows: ToastRow[]
  try {
    rows = readToasts()
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }

  const filter = currentFilter()
  const recent = rows
    .slice(-8)
    .reverse()
    .map(row => {
      const xml = payloadToText(row.payload) ?? ''
      return {
        app: readableApp(row.app),
        source: parseToast(xml).source,
        title: parseToast(xml).title,
        details: describeToast(xml),
        at: fileTimeToIso(String(row.arrival)),
        matches: matchesFilter(xml, row.app, filter)
      }
    })
  return { ok: true, recent }
}
