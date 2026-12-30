import { useEffect, useState } from 'react'

export type CarThingState = 'unknown' | 'not_found' | 'not_installed' | 'installing' | 'ready'

const LAST_STATE_KEY = 'lastCarThingState'

// Launching with a CarThing that was ready last time goes straight to its settings
function lastKnownState(): CarThingState {
  try {
    return localStorage.getItem(LAST_STATE_KEY) === 'ready' ? 'ready' : 'unknown'
  } catch {
    return 'unknown'
  }
}

/** The CarThing's state as the main process reports it, asked for once on mount */
export function useCarThing(): CarThingState {
  const [state, setState] = useState<CarThingState>(lastKnownState)

  useEffect(() => {
    const off = window.api.on('carThingState', s => {
      const next = s as CarThingState
      setState(next)
      try {
        localStorage.setItem(LAST_STATE_KEY, next)
      } catch {
        // storage is only a hint for the next launch
      }
    })
    window.api.triggerCarThingStateUpdate()
    return off
  }, [])

  return state
}
