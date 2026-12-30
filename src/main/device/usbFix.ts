import fs from 'fs'
import path from 'path'
import { log, LogLevel } from '../core/log.js'
import { resourceFile } from '../core/paths.js'
import { adb, deviceShell } from './adb.js'
import { carThing, find } from './carthing.js'

export interface PatchInfo {
  name: string
  description: string
  installed: boolean
}

const NAME = 'usb'
const DESCRIPTION = 'Reconnects the CarThing after your PC sleeps or restarts'
const SCRIPT_ON_DEVICE = '/sbin/restart_usb'
const RULE_ON_DEVICE = '/etc/udev/rules.d/50-usb.rules'

async function isInstalled(serial: string): Promise<boolean> {
  const out = await deviceShell(
    serial,
    `if [ -e ${SCRIPT_ON_DEVICE} ]; then echo yes; else echo no; fi`
  )
  return out.trim() === 'yes'
}

// The root filesystem is read-only: it is opened for the copy and always closed again.
async function apply(serial: string): Promise<void> {
  const script = resourceFile('common', 'usb', 'vibething-usb.sh')
  const rule = resourceFile('common', 'usb', '50-usb.rules')
  for (const file of [script, rule]) {
    if (!fs.existsSync(file)) throw new Error(`usb_file_missing: ${path.basename(file)}`)
  }

  await deviceShell(serial, 'mount -o remount,rw /')
  try {
    await adb(['-s', serial, 'push', script, SCRIPT_ON_DEVICE])
    await adb(['-s', serial, 'push', rule, RULE_ON_DEVICE])
    await deviceShell(serial, `chmod 755 ${SCRIPT_ON_DEVICE} && chmod 644 ${RULE_ON_DEVICE} && sync`)
  } finally {
    try {
      await deviceShell(serial, 'sync; mount -o remount,ro /')
    } catch (e) {
      log(`Could not remount / read-only: ${e instanceof Error ? e.message : String(e)}`, 'usb', LogLevel.ERROR)
    }
  }

  await carThing.reboot(serial)
  log('USB fix applied, CarThing rebooting', 'usb')
}

export async function getPatches(): Promise<PatchInfo[] | false> {
  const serial = await find()
  if (!serial) return false
  const installed = await isInstalled(serial)
  return [{ name: NAME, description: DESCRIPTION, installed }]
}

export async function applyPatch(name: string): Promise<void> {
  if (name !== NAME) throw new Error(`unknown_patch: ${name}`)
  const serial = await find()
  if (!serial) throw new Error('No CarThing found')
  await apply(serial)
}

