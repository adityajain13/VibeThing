import { app } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'
import { server } from '../server/server.js'
import { adb, deviceShell } from './adb.js'
import { clientDir } from './clientFiles.js'

const WEBAPP = '/usr/share/qt-superbird-app/webapp'
const STAGE = '/tmp/webapp'
const MARKER = `${WEBAPP}/.vibething`
const OLD_MARKER = `${WEBAPP}/.glancething`
const BACKLIGHT = '/sys/devices/platform/backlight/backlight/aml-bl/brightness'
const FADE_TOKEN = '/tmp/vibething-fade'
const FADE_STEPS = 10
const SCOPE = 'carthing'

export interface Device {
  serial: string
  state: string
}

export interface Health {
  uptimeSec: number | null
  memAvailableMb: number | null
  memTotalMb: number | null
}

// ---- pure parsers (exported for tests) ----

export function parseDevices(output: string): Device[] {
  const devices: Device[] = []
  for (const line of output.split(/\r?\n/)) {
    const [serial, state] = line.trim().split(/\s+/)
    if (!serial || !state || serial === 'List') continue
    devices.push({ serial, state })
  }
  return devices
}

// The device stores 255 for darkest and 0 for brightest; the app uses 0 (dark) to 1 (bright).
export function parseBrightness(raw: string): number | null {
  const n = parseInt(raw.trim(), 10)
  if (Number.isNaN(n)) return null
  return 1 - n / 255
}

export function toRawBrightness(value: number): number {
  const clamped = Math.min(1, Math.max(0, value))
  return 255 - Math.round(clamped * 255)
}

export function parseHealth(uptime: string, meminfo: string): Health {
  const up = parseFloat(uptime.trim().split(/\s+/)[0])
  const kb = (key: string): number | null => {
    const match = new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(meminfo)
    return match ? Number(match[1]) : null
  }
  const total = kb('MemTotal')
  const available = kb('MemAvailable')
  return {
    uptimeSec: Number.isFinite(up) ? Math.floor(up) : null,
    memTotalMb: total === null ? null : Math.round(total / 1024),
    memAvailableMb: available === null ? null : Math.round(available / 1024)
  }
}

// ---- device lookup ----

let lastFound: string | null | undefined = undefined

function looksLikeCarThing(output: string): boolean {
  return output.includes('webapp') && !/No such file|not found/i.test(output)
}

async function isCarThing(serial: string): Promise<boolean> {
  try {
    return looksLikeCarThing(await deviceShell(serial, `ls -d ${WEBAPP}/`))
  } catch {
    // old adb prints the error and exits 0, new adb rejects: both mean "no"
    return false
  }
}

async function findSerial(): Promise<string | null> {
  const devices = parseDevices(await adb(['devices']))
  for (const device of devices) {
    if (device.state !== 'device') continue
    if (await isCarThing(device.serial)) return device.serial
  }
  return null
}

export async function find(): Promise<string | null> {
  let serial: string | null = null
  try {
    serial = await findSerial()
  } catch (e) {
    log(`adb could not list devices: ${e instanceof Error ? e.message : String(e)}`, SCOPE, LogLevel.WARN)
    return null
  }

  if (serial) {
    if (serial !== lastFound) log(`Found CarThing: ${serial}`, SCOPE)
    lastFound = serial
    return serial
  }

  if (lastFound === undefined) {
    const seen = parseDevices(await adb(['devices']).catch(() => ''))
      .map(d => d.serial)
      .join(', ')
    log(`No CarThing found. adb sees devices: ${seen || 'none'}`, SCOPE)
  } else if (lastFound !== null) {
    log('CarThing no longer found', SCOPE, LogLevel.WARN)
  }
  lastFound = null
  return null
}

async function serialOrFind(serial?: string): Promise<string> {
  if (serial) return serial
  const found = await find()
  if (!found) throw new Error('No CarThing found')
  return found
}

// ---- install state ----

export async function isInstalled(serial: string): Promise<boolean> {
  const out = await deviceShell(
    serial,
    `if [ -e ${MARKER} ] || [ -e ${OLD_MARKER} ]; then echo yes; else echo no; fi`
  )
  return out.trim() === 'yes'
}

export async function install(serial?: string): Promise<void> {
  const id = await serialOrFind(serial)
  await restore(id, false)

  const source = clientDir()
  await adb(['-s', id, 'push', source, STAGE], { timeoutMs: 120000 })

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-pw-'))
  try {
    const passwordFile = path.join(stage, 'ws-password')
    fs.writeFileSync(passwordFile, server.password())
    await adb(['-s', id, 'push', passwordFile, `${STAGE}/ws-password`])
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }

  await deviceShell(id, `touch ${STAGE}/.vibething && mount --bind ${STAGE} ${WEBAPP}`)
  await restartBrowser(id)
  store.set('installedClientVersion', app.getVersion())
  log(`Installed client ${app.getVersion()} on ${id}`, SCOPE)
}

export async function restore(serial?: string, restartBrowserToo = true): Promise<void> {
  const id = await serialOrFind(serial)
  await deviceShell(
    id,
    `if mountpoint -q ${WEBAPP}; then umount ${WEBAPP}; fi; rm -rf ${STAGE}`
  )
  if (restartBrowserToo) await restartBrowser(id)
}

export async function reboot(serial?: string): Promise<void> {
  const id = await serialOrFind(serial)
  await adb(['-s', id, 'reboot'])
}

export async function restartBrowser(serial?: string): Promise<void> {
  const id = await serialOrFind(serial)
  await deviceShell(id, 'supervisorctl restart chromium')
}

export async function connectPort(serial?: string): Promise<void> {
  const id = await serialOrFind(serial)
  const port = server.info().port
  if (port === null) throw new Error('Server is not running')
  await adb(['-s', id, 'reverse', 'tcp:1337', `tcp:${port}`])
}

export async function health(serial: string): Promise<Health> {
  const out = await deviceShell(serial, 'cat /proc/uptime; cat /proc/meminfo')
  const [uptime, ...rest] = out.split(/\r?\n/)
  return parseHealth(uptime ?? '', rest.join('\n'))
}

// ---- brightness ----

async function backlightDevice(serial?: string): Promise<string> {
  return serialOrFind(serial)
}

async function getBrightness(serial?: string): Promise<number> {
  const id = await backlightDevice(serial)
  const value = parseBrightness(await deviceShell(id, `cat ${BACKLIGHT}`))
  if (value === null) throw new Error('Could not read brightness')
  return value
}

async function setBrightness(value: number, serial?: string): Promise<void> {
  const id = await backlightDevice(serial)
  await deviceShell(id, `echo ${toRawBrightness(value)} > ${BACKLIGHT}`)
}

// One device script runs all the steps, so each step is not a separate adb call.
// A newer fade writes a new token; an older script sees it and stops.
async function fadeBrightness(value: number, serial?: string): Promise<void> {
  const id = await backlightDevice(serial)
  const target = Math.max(toRawBrightness(value), 1)
  const token = `${Date.now()}${Math.floor(Math.random() * 1e6)}`
  const script = [
    `echo ${token} > ${FADE_TOKEN}`,
    `cur=$(cat ${BACKLIGHT})`,
    `i=1`,
    `while [ $i -le ${FADE_STEPS} ]; do`,
    `  [ "$(cat ${FADE_TOKEN})" = "${token}" ] || exit 0`,
    `  echo $(( cur + (${target} - cur) * i / ${FADE_STEPS} )) > ${BACKLIGHT}`,
    `  sleep 0.1 2>/dev/null || true`,
    `  i=$((i + 1))`,
    `done`
  ].join('\n')
  await deviceShell(id, script)
}

async function isAutoBrightness(serial?: string): Promise<boolean> {
  const id = await backlightDevice(serial)
  // some versions exit with an error for a stopped program, so the exit code is ignored
  const out = await deviceShell(id, 'supervisorctl status backlight; true')
  return /RUNNING/.test(out)
}

async function setAutoBrightness(on: boolean, serial?: string): Promise<void> {
  const id = await backlightDevice(serial)
  try {
    await deviceShell(id, `supervisorctl ${on ? 'start' : 'stop'} backlight`)
  } catch (e) {
    // supervisor calls "already started" and "not running" errors; both are what we want
    const text = e instanceof Error ? e.message : String(e)
    if (!/already|not running/i.test(text)) throw e
  }
}

export const brightness = {
  get: getBrightness,
  set: setBrightness,
  fade: fadeBrightness,
  isAuto: isAutoBrightness,
  setAuto: setAutoBrightness
}

export const carThing = {
  find,
  isInstalled,
  install,
  restore,
  reboot,
  restartBrowser,
  connectPort,
  health,
  brightness
}
