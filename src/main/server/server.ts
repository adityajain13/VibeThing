import { randomBytes, timingSafeEqual } from 'crypto'
import { WebSocketServer, type RawData } from 'ws'

import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'
import { freePort, portIsFree } from '../core/net.js'
import { checkNight, endNight } from '../features/night.js'
import { getClientConfig, getPublicMacros } from '../features/config.js'
import * as shortcuts from '../features/shortcuts.js'
import { windowsHelper } from '../features/windowsHelper.js'
import { weatherProvider } from '../features/widgets/weather.js'
import { systemProvider } from '../features/widgets/system.js'
import { calendarProvider } from '../features/widgets/calendar.js'
import { mixerProvider } from '../features/widgets/mixer.js'
import { notificationsProvider, unreadProvider } from '../features/widgets/notifications.js'
import { media, parseSource } from '../media/manager.js'
import { broadcast, clients, send, type Client } from './clients.js'
import { formatNow, startClock } from './clock.js'
import { dispatch } from './routes.js'
import { registerProvider, stopAllProviders } from './topics.js'

/** Messages are small; anything bigger is refused by the socket */
const MAX_MESSAGE_BYTES = 1024 * 1024
const NIGHT_CHECK_MS = 30 * 1000
const NIGHT_FIRST_CHECK_MS = 2000
const PASSWORD_KEY = 'socketPassword'

export interface ServerInfo {
  running: boolean
  port: number | null
}

/**
 * The WebSocket server the CarThing and the desktop app talk to. It listens on
 * this PC only: the CarThing reaches it through `adb reverse`.
 */
class Server {
  private wss: WebSocketServer | null = null
  private port: number | null = null
  private starting: Promise<void> | null = null
  private stopClock: (() => void) | null = null
  private nightTimer: NodeJS.Timeout | null = null
  private nightFirst: NodeJS.Timeout | null = null
  private wired = false
  private readonly listeners = new Set<(info: ServerInfo) => void>()

  info(): ServerInfo {
    return { running: this.wss !== null, port: this.port }
  }

  onStatus(fn: (info: ServerInfo) => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  broadcast(type: string, data: unknown, action?: string): void {
    broadcast(type, data, action)
  }

  /** The password the CarThing signs in with. Made on first use, then kept. */
  password(): string {
    const existing = store.getSecret(PASSWORD_KEY)
    if (existing && /^[0-9a-f]{64}$/.test(existing)) return existing
    const made = randomBytes(32).toString('hex')
    store.setSecret(PASSWORD_KEY, made)
    return made
  }

  /** Starts listening. Does nothing when already running; rejects when the port cannot be opened. */
  start(): Promise<void> {
    if (this.wss) return Promise.resolve()
    if (!this.starting) this.starting = this.open().finally(() => (this.starting = null))
    return this.starting
  }

  async stop(): Promise<void> {
    const wss = this.wss
    if (!wss) return
    this.wss = null
    this.port = null

    this.stopClock?.()
    this.stopClock = null
    this.clearNightTimers()
    await endNight().catch(err => log(`Couldn't restore brightness: ${err}`, 'Server', LogLevel.WARN))
    await stopAllProviders()
    windowsHelper.stop()
    await media.stop()

    for (const ws of clients) ws.terminate()
    clients.clear()
    await new Promise<void>(resolve => wss.close(() => resolve()))
    log('Stopped', 'Server')
    this.emitStatus()
  }

  async restart(): Promise<void> {
    await this.stop()
    await this.start()
  }

  private async open(): Promise<void> {
    const port = await this.choosePort()
    const wss = new WebSocketServer({ host: '127.0.0.1', port, maxPayload: MAX_MESSAGE_BYTES })

    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        wss.off('listening', onListening)
        wss.close()
        reject(err)
      }
      const onListening = () => {
        wss.off('error', onError)
        resolve()
      }
      wss.once('listening', onListening)
      wss.once('error', onError)
    })
    wss.on('error', err => log(`Socket error: ${err.message}`, 'Server', LogLevel.ERROR))
    wss.on('connection', ws => this.onConnection(ws as Client))

    this.wss = wss
    this.port = port
    this.wire()
    this.stopClock = startClock()
    this.nightFirst = setTimeout(() => void checkNight().catch(logNightError), NIGHT_FIRST_CHECK_MS)
    this.nightTimer = setInterval(() => void checkNight().catch(logNightError), NIGHT_CHECK_MS)
    void media.use(parseSource(store.get('playbackHandler')))
    log(`Started on port ${port}`, 'Server')
    this.emitStatus()
  }

  /** The saved port when it is free; otherwise any free one, and the setting is cleared */
  private async choosePort(): Promise<number> {
    const wanted = store.get<number>('port')
    if (typeof wanted === 'number' && (await portIsFree(wanted))) return wanted
    if (wanted !== null && wanted !== undefined) {
      log(`Port ${String(wanted)} is in use; using another one`, 'Server', LogLevel.WARN)
      store.set('port', null)
    }
    return freePort()
  }

  private onConnection(ws: Client) {
    clients.add(ws)
    ws.on('message', (raw: RawData) => void this.onMessage(ws, raw))
    ws.on('close', () => clients.delete(ws))
    ws.on('error', err => log(`Client error: ${err.message}`, 'Server', LogLevel.DEBUG))
  }

  private async onMessage(ws: Client, raw: RawData) {
    const msg = parseMessage(raw.toString())
    if (!msg || typeof msg.type !== 'string') return
    const action = typeof msg.action === 'string' ? msg.action : undefined
    log(`Received ${action ? `${msg.type}/${action}` : msg.type}`, 'Server', LogLevel.DEBUG)

    if (!ws.authenticated) {
      if (msg.type === 'auth' && this.checkPassword(msg.data)) {
        ws.authenticated = true
        send(ws, 'auth', 'Authenticated')
        return
      }
      send(ws, 'error', 'Unauthorized')
      return
    }
    await dispatch(ws, msg.type, action, msg.data)
  }

  private checkPassword(given: unknown): boolean {
    if (typeof given !== 'string') return false
    const expected = Buffer.from(this.password())
    const got = Buffer.from(given)
    return got.length === expected.length && timingSafeEqual(got, expected)
  }

  /** Subscribes once to the settings and widgets this server must act on */
  private wire() {
    if (this.wired) return
    this.wired = true

    registerProvider(weatherProvider)
    registerProvider(systemProvider)
    registerProvider(calendarProvider)
    registerProvider(mixerProvider)
    registerProvider(notificationsProvider)
    registerProvider(unreadProvider)

    media.on('playback', (data: unknown) => broadcast('playback', data))

    store.onChange('playbackHandler', value => {
      if (this.wss) void media.use(parseSource(value))
    })
    const pushConfig = () => broadcast('config', { ...getClientConfig(), macros: getPublicMacros() })
    store.onChange('clientConfig', pushConfig)
    store.onChange('macros', pushConfig)
    const pushTime = () => broadcast('time', formatNow())
    store.onChange('timeFormat', pushTime)
    store.onChange('dateFormat', pushTime)
    store.onChange('shortcuts', () => broadcast('apps', shortcuts.list()))
    store.onChange('port', value => {
      // only a number is a request to move; clearing the setting keeps the current port
      if (typeof value === 'number' && this.wss && value !== this.port) void this.restart()
    })
  }

  private clearNightTimers() {
    if (this.nightFirst) clearTimeout(this.nightFirst)
    if (this.nightTimer) clearInterval(this.nightTimer)
    this.nightFirst = null
    this.nightTimer = null
  }

  private emitStatus() {
    const info = this.info()
    for (const fn of this.listeners) fn(info)
  }
}

/** A message is a JSON object; anything else is ignored */
function parseMessage(text: string): { type?: unknown; action?: unknown; data?: unknown } | null {
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function logNightError(err: unknown) {
  log(`Night check failed: ${err}`, 'Night', LogLevel.WARN)
}

export const server = new Server()
