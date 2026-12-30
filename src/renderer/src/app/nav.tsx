import { useSyncExternalStore } from 'react'

// The window has two pages and at most one open sheet. Changing page closes the sheet.

export type SetupStart = 'music'
export type SheetName = 'settings' | 'customize' | 'shortcuts' | 'developer'

export type Page =
  | { name: 'home' }
  // key changes on every visit, so Setup always starts fresh
  | { name: 'setup'; start?: SetupStart; key: number }

export interface NavState {
  page: Page
  sheet: SheetName | null
}

let state: NavState = { page: { name: 'home' }, sheet: null }
const listeners = new Set<() => void>()
let visits = 0

function update(next: NavState) {
  state = next
  listeners.forEach(fn => fn())
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function useNav(): NavState {
  return useSyncExternalStore(subscribe, () => state)
}

export function goHome() {
  update({ page: { name: 'home' }, sheet: null })
}

export function goSetup(start?: SetupStart) {
  visits += 1
  update({ page: { name: 'setup', start, key: visits }, sheet: null })
}

export function openSheet(sheet: SheetName | null) {
  if (sheet === state.sheet) return
  update({ ...state, sheet })
}

export function closeSheet() {
  openSheet(null)
}
