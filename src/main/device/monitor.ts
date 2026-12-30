import { app } from 'electron'
import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'
import { nightMessage } from '../features/night.js'
import { server } from '../server/server.js'
import { applyNormal, isAsleep, manualLevel, setAsleep, wantsAuto } from './backlight.js'
import { brightness, carThing, find, health, type Health } from './carthing.js'

export type MonitorState = 'not_found' | 'installing' | 'ready' | 'not_installed'

const SCOPE = 'monitor'
const PASS_MS = 5000
const HEALTH_LOG_MS = 10 * 60 * 1000
const MEMORY_CHECK_MS = 2 * 60 * 1000
const LOW_MEMORY_MB = 40
const OK_MEMORY_MB = 60
const RESTART_GAP_MS = 30 * 60 * 1000
const BRIGHTNESS_TOLERANCE = 0.01

export interface MemoryMemo {
  low: boolean
  lastRestart: number
}

export interface MemoryDecision {
  action: 'none' | 'reload' | 'restart'
  memo: MemoryMemo
}

// Pure: what to do about free memory on the CarThing. First low reading reloads the page;
// still low at the next check restarts the browser, at most every 30 minutes.
export function decideMemory(freeMb: number, memo: MemoryMemo, now: number): MemoryDecision {
  if (freeMb > OK_MEMORY_MB) return { action: 'none', memo: { ...memo, low: false } }
  if (freeMb >= LOW_MEMORY_MB) return { action: 'none', memo }
  if (!memo.low) return { action: 'reload', memo: { ...memo, low: true } }
  if (now - memo.lastRestart >= RESTART_GAP_MS) {
    return { action: 'restart', memo: { low: true, lastRestart: now } }
  }
  return { action: 'none', memo }
}

// Night mode and sleep own the backlight; the monitor keeps off it then.
function backlightOwnedElsewhere(): boolean {
  return isAsleep() || nightMessage().active
}

let onStateChange: ((state: MonitorState) => void) | null = null
let current: MonitorState | null = null
let running: Promise<void> | null = null
let memo: MemoryMemo = { low: false, lastRestart: Number.NEGATIVE_INFINITY }
let lastMemoryCheck = 0
let lastHealthLog = 0
let timer: NodeJS.Timeout | null = null
let lastSerial: string | null = null

function emit(state: MonitorState): void {
  // sent every time: a window that just opened has not heard the earlier ones
  current = state
  onStateChange?.(state)
}

function describe(h: Health): string {
  const up = h.uptimeSec ?? '?'
  const free = h.memAvailableMb ?? '?'
  const total = h.memTotalMb ?? '?'
  return `uptime ${up}s, memory ${free} of ${total} MB free`
}

function logHealth(h: Health, why?: string): void {
  log(`CarThing health: ${describe(h)}${why ? ` (${why})` : ''}`, SCOPE)
}

async function readHealth(serial: string): Promise<Health | null> {
  try {
    return await health(serial)
  } catch (e) {
    log(`Could not read CarThing health: ${e instanceof Error ? e.message : String(e)}`, SCOPE, LogLevel.WARN)
    return null
  }
}

async function attempt(label: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work()
  } catch (e) {
    log(`${label} failed: ${e instanceof Error ? e.message : String(e)}`, SCOPE, LogLevel.WARN)
  }
}

async function syncBrightness(serial: string): Promise<void> {
  if (wantsAuto()) {
    if (!(await brightness.isAuto(serial))) await brightness.setAuto(true, serial)
    return
  }
  if (await brightness.isAuto(serial)) await brightness.setAuto(false, serial)
  const level = manualLevel()
  const now = await brightness.get(serial)
  if (Math.abs(now - level) >= BRIGHTNESS_TOLERANCE) await brightness.set(level, serial)
}

async function keepRunning(serial: string): Promise<void> {
  if (server.info().running) {
    await attempt('Connecting the CarThing port', () => carThing.connectPort(serial))
  }
  if (!backlightOwnedElsewhere()) {
    await attempt('Syncing brightness', () => syncBrightness(serial))
  }

  const now = Date.now()
  if (now - lastMemoryCheck < MEMORY_CHECK_MS) return
  lastMemoryCheck = now

  const h = await readHealth(serial)
  if (!h) return
  if (now - lastHealthLog >= HEALTH_LOG_MS) {
    lastHealthLog = now
    logHealth(h)
  }

  if (h.memAvailableMb === null) return
  const decision = decideMemory(h.memAvailableMb, memo, now)
  memo = decision.memo
  if (decision.action === 'reload') {
    log(`Memory low (${h.memAvailableMb} MB free), reloading the page`, SCOPE, LogLevel.WARN)
    server.broadcast('reload', null)
  } else if (decision.action === 'restart') {
    log(`Memory still low (${h.memAvailableMb} MB free), restarting the browser`, SCOPE, LogLevel.WARN)
    await attempt('Restarting the browser', () => carThing.restartBrowser(serial))
  }
}

async function pass(): Promise<void> {
  const serial = await find()
  lastSerial = serial
  if (!serial) {
    setAsleep(false)
    emit('not_found')
    return
  }

  const version = app.getVersion()
  const installed = await carThing.isInstalled(serial)
  const installedVersion = store.get<string>('installedClientVersion')
  const outdated = installed && installedVersion !== version
  const autoInstall = store.get<boolean>('installAutomatically') === true

  // the client lives in the CarThing's /tmp, so it only goes missing when the CarThing restarts
  if (!installed && current !== 'not_installed') {
    setAsleep(false)
    memo = { ...memo, low: false }
    const h = await readHealth(serial)
    if (h) logHealth(h, 'the CarThing has restarted')
  }

  if (outdated || (!installed && autoInstall)) {
    emit('installing')
    try {
      await carThing.install(serial)
    } catch (e) {
      log(`Install failed: ${e instanceof Error ? e.message : String(e)}`, SCOPE, LogLevel.ERROR)
      emit('not_installed')
      return
    }
  } else if (!installed) {
    emit('not_installed')
    return
  }

  emit('ready')
  await keepRunning(serial)
}

// One pass at a time: a call during a running pass waits for that pass.
export function check(): Promise<void> {
  if (!running) {
    running = pass()
      .catch(e => {
        log(`Monitor pass failed: ${e instanceof Error ? e.message : String(e)}`, SCOPE, LogLevel.WARN)
      })
      .finally(() => {
        running = null
      })
  }
  return running
}

// Settings changes apply at once when the CarThing is ready; otherwise the next pass picks them up.
async function onBrightnessSetting(): Promise<void> {
  const serial = lastSerial
  if (!serial || current !== 'ready' || backlightOwnedElsewhere()) return
  await attempt('Changing brightness', async () => {
    if (!wantsAuto()) await brightness.setAuto(false, serial)
    await applyNormal(serial)
  })
}

export function startMonitor(onState: (state: MonitorState) => void): () => void {
  onStateChange = onState
  const offBrightness = store.onChange('brightness', onBrightnessSetting)
  const offAuto = store.onChange('autoBrightness', onBrightnessSetting)
  timer = setInterval(() => {
    void check()
  }, PASS_MS)
  void check()
  return () => {
    if (timer) clearInterval(timer)
    timer = null
    onStateChange = null
    offBrightness()
    offAuto()
  }
}
