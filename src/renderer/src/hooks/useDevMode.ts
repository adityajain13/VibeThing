import { useEffect, useSyncExternalStore } from 'react'

// One shared value, so the titlebar, Settings and Developer all change together
let devMode = false
const listeners = new Set<() => void>()
let loaded = false

function publish(next: boolean) {
  devMode = next
  listeners.forEach(fn => fn())
}

async function refresh() {
  publish(await window.api.isDevMode())
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** Developer mode: [on, turn on or off]. Turning it on happens from the About tab */
export function useDevMode(): [boolean, (on: boolean) => Promise<void>] {
  const on = useSyncExternalStore(subscribe, () => devMode)

  useEffect(() => {
    if (loaded) return
    loaded = true
    refresh()
  }, [])

  async function setDevMode(next: boolean) {
    await window.api.setStorageValue('devMode', next)
    await refresh()
  }

  return [on, setDevMode]
}
