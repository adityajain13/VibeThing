import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'
import { brightness } from '../device/carthing.js'
import { applyNormal, isAsleep } from '../device/backlight.js'
import { broadcast } from '../server/clients.js'
import { getClientConfig } from './config.js'

/**
 * Night mode: between two times of day the CarThing is dimmed and (optionally)
 * shows only a clock. Decided here because the PC has a reliable clock and
 * adb access to the backlight; the client is told via a 'night' message.
 */

let active = false

function minutes(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function isNightTime(start: string, end: string, d = new Date()) {
  const now = d.getHours() * 60 + d.getMinutes()
  const s = minutes(start)
  const e = minutes(end)
  if (s === e) return false
  // a window like 23:00-07:00 wraps past midnight
  return s < e ? now >= s && now < e : now >= s || now < e
}

export function nightMessage() {
  const { night } = getClientConfig().behaviour
  return { active, clockOnly: night.clockOnly }
}

/** The brightness for right now: dimmed at night, the settings' own otherwise */
export async function applyBrightness() {
  // waking the CarThing calls this again
  if (isAsleep()) return
  const { night } = getClientConfig().behaviour
  try {
    if (active) {
      await brightness.setAuto(false)
      await brightness.fade(Math.max(0.01, night.brightness / 100))
    } else {
      await applyNormal()
    }
  } catch (err) {
    log(`Couldn't change brightness: ${err}`, 'Night', LogLevel.WARN)
  }
}

/** Re-evaluate now; call on a timer and whenever the config changes */
export async function checkNight() {
  const { night } = getClientConfig().behaviour
  const should = night.enabled && isNightTime(night.start, night.end)
  if (should === active) {
    // still push clockOnly changes while active
    broadcast('night', nightMessage())
    return
  }
  active = should
  log(`Night mode ${active ? 'on' : 'off'}`, 'Night')
  broadcast('night', nightMessage())
  await applyBrightness()
}

/** Restore normal brightness, e.g. when the server stops mid-night */
export async function endNight() {
  if (!active) return
  active = false
  await applyBrightness()
}

// the night times live in the client config; a change counts right away
store.onChange('clientConfig', () => checkNight())
