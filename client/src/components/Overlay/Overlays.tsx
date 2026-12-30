import { useEffect, useRef, useState } from 'react'

import { send, useLink, useMessage } from '@/lib/link.ts'
import { clearBusy, setCover, useBusy } from '@/lib/overlay.ts'

import Overlay from './Overlay.tsx'

/** A requested update shows for this long, then the screen comes back */
const UPDATE_SHOW_MS = 60 * 1000

/**
 * The one overlay at a time, in order: a restore or restart in progress,
 * an update, the first welcome, then a reconnect.
 */
const Overlays: React.FC = () => {
  const { ready, everReady } = useLink()
  const busy = useBusy()
  const [updating, setUpdating] = useState(false)
  // 'update' is sent once per connection
  const asked = useRef(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!ready) return
    asked.current = false
    // coming back up means a restore or restart has finished
    clearBusy()
    send('version')
  }, [ready])

  useMessage('version', data => {
    if (data === __VERSION__ || asked.current) return
    asked.current = true
    send('update')
    setUpdating(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setUpdating(false), UPDATE_SHOW_MS)
  })

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    },
    []
  )

  const shown = Boolean(busy) || updating || !ready
  useEffect(() => setCover('overlay', shown), [shown])

  if (busy) return <Overlay spinner title={busy} />
  if (updating) return <Overlay spinner title="Updating..." />
  if (!everReady)
    return (
      <Overlay
        image="./icon.png"
        title="VibeThing"
        note="Open VibeThing on your PC to get started."
      />
    )
  if (!ready) return <Overlay spinner title="Reconnecting..." />
  return null
}

export default Overlays
