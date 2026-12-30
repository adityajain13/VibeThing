import { useSyncExternalStore } from 'react'

import { getLinkState, on, send, subscribe as subscribeLink } from '@/lib/link.ts'

/** Time and date strings formatted by the desktop app (the CarThing has no reliable clock) */
export interface ServerTime {
  time: string
  date: string
}

const REFRESH_MS = 15 * 1000

let current: ServerTime | null = null
const listeners = new Set<() => void>()

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

on('time', data => {
  const next = data as ServerTime | null
  if (!next) return
  if (current && current.time === next.time && current.date === next.date) return
  current = next
  listeners.forEach(fn => fn())
})

const ask = () => send('time')

// ask once the PC is ready, then keep the minute fresh for the clocks
subscribeLink(() => {
  if (getLinkState().ready) ask()
})
setInterval(ask, REFRESH_MS)

export function useServerTime(): ServerTime | null {
  return useSyncExternalStore(subscribe, () => current)
}
