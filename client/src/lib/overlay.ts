import { useSyncExternalStore } from 'react'

/**
 * Two small stores shared by the menu, overlays and input:
 * - covered: the app behind is blurred while anything claims it
 * - busy: a text for the overlay while the PC restores or restarts
 */

const BUSY_MS = 60 * 1000

const listeners = new Set<() => void>()
const claims = new Set<string>()
let busyText: string | null = null
let busyTimer: ReturnType<typeof setTimeout> | null = null

function emit() {
  listeners.forEach(fn => fn())
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** Each claimant (menu, overlay) says whether it is on screen */
export function setCover(key: string, on: boolean) {
  if (claims.has(key) === on) return
  if (on) claims.add(key)
  else claims.delete(key)
  emit()
}

export function useCovered(): boolean {
  return useSyncExternalStore(subscribe, () => claims.size > 0)
}

export function showBusy(text: string) {
  busyText = text
  if (busyTimer) clearTimeout(busyTimer)
  busyTimer = setTimeout(clearBusy, BUSY_MS)
  emit()
}

export function clearBusy() {
  if (busyTimer) clearTimeout(busyTimer)
  busyTimer = null
  if (busyText === null) return
  busyText = null
  emit()
}

export function useBusy(): string | null {
  return useSyncExternalStore(subscribe, () => busyText)
}
