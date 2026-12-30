import { useEffect, useState } from 'react'

export type UpdateState = Awaited<ReturnType<Window['api']['getUpdateState']>>

/** The updater's current state, kept up to date as the main process reports changes */
export function useUpdateState(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null)

  useEffect(() => {
    // a change that arrives before the first read is newer than that read
    let changed = false

    const removeListener = window.api.on('updateState', s => {
      changed = true
      setState(s as UpdateState)
    })

    window.api.getUpdateState().then(s => {
      if (!changed) setState(s)
    })

    return () => removeListener()
  }, [])

  return state
}
