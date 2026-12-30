import * as store from '../core/store.js'
import { brightness } from './carthing.js'

const MANUAL_DEFAULT = 0.5
let asleep = false

/** While the CarThing sleeps, only waking it may change the backlight */
export function setAsleep(on: boolean): void {
  asleep = on
}

export function isAsleep(): boolean {
  return asleep
}

/** Auto brightness is on unless it was turned off */
export function wantsAuto(): boolean {
  return store.get<boolean>('autoBrightness') !== false
}

export function manualLevel(): number {
  const level = store.get<number>('brightness')
  return typeof level === 'number' ? level : MANUAL_DEFAULT
}

/** The brightness from the settings, for when nothing else dims the screen */
export async function applyNormal(serial?: string): Promise<void> {
  if (wantsAuto()) return brightness.setAuto(true, serial)
  await brightness.fade(manualLevel(), serial)
}
