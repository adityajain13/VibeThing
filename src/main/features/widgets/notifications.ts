import fs from 'fs'
import path from 'path'
import { app } from 'electron'
import { DatabaseSync } from 'node:sqlite'

import * as store from '../../core/store.js'
import { hasSubscribers, publish, type TopicProvider } from '../../server/topics.js'
import { log, LogLevel } from '../../core/log.js'
import {
  fileTimeToIso,
  matchesFilter,
  parseToast,
  payloadToText,
  readableApp,
  SeenToasts,
  toastKey
} from './toasts.js'

export interface CarThingNotification {
  id: number
  title: string
  body: string
  source: string
  at: number
}

/** One of the newest toasts, without its title or body (those are private) */
export interface RecentToast {
  app: string
  source: string
  at: string
  matches: boolean
}

const POLL_MS = 2000
const MAX_PER_POLL = 3
/** How many of the newest toasts are read on each poll */
const READ_LIMIT = 40
const SCOPE = 'Notifications'
const DEFAULT_FILTER = 'messages.google.com'

let seen: SeenToasts | null = null
let timer: NodeJS.Timeout | null = null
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
function openCopy(): DatabaseSync {
  const dir = copyDir()
  fs.mkdirSync(dir, { recursive: true })
  for (const f of ['wpn.db', 'wpn.db-wal', 'wpn.db-shm']) {
    try {
      fs.rmSync(path.join(dir, f), { force: true })
    } catch {
      // ignore, the copy below will overwrite or fail
    }
  }

  const src = dbPath()
  const dest = path.join(dir, 'wpn.db')
  fs.copyFileSync(src, dest)
  if (fs.existsSync(`${src}-wal`)) fs.copyFileSync(`${src}-wal`, `${dest}-wal`)

  return new DatabaseSync(dest)
}

interface ToastRow {
  ord: unknown
  arrival: string
  payload: unknown
  app: string | null
}

/** The newest toasts, oldest first. Order alone can repeat, so rows are keyed later with their arrival time. */
function readToasts(): ToastRow[] {
  const db = openCopy()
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

export const notificationsProvider: TopicProvider = {
  topic: 'notifications',
  async start() {
    if (process.platform !== 'win32') return

    seen = null
    if (timer) clearInterval(timer)
    timer = setInterval(poll, POLL_MS)
    await poll()
  },
  stop() {
    if (timer) clearInterval(timer)
    timer = null
  },
  latest: () => null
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
  return hasSubscribers('notifications')
}

/** Checks that the Windows notification database can be read, and lists the newest toasts (no titles or bodies) */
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
        at: fileTimeToIso(String(row.arrival)),
        matches: matchesFilter(xml, row.app, filter)
      }
    })
  return { ok: true, recent }
}
