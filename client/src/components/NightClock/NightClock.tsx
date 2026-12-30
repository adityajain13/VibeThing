import { useEffect, useRef, useState } from 'react'

import { send, useLink, useMessage } from '@/lib/link.ts'
import { useServerTime } from '@/lib/useServerTime.ts'

import styles from './NightClock.module.css'

/** How long a tap shows the normal screens before the clock comes back */
const PEEK_MS = 60 * 1000

/** Night mode's dim, clock-only view. The PC decides when it's night. */
const NightClock: React.FC = () => {
  const { ready } = useLink()
  const time = useServerTime()
  const [night, setNight] = useState({ active: false, clockOnly: true })
  const [peeking, setPeeking] = useState(false)
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  function peek() {
    setPeeking(true)
    if (peekTimer.current) clearTimeout(peekTimer.current)
    peekTimer.current = setTimeout(() => setPeeking(false), PEEK_MS)
  }

  useEffect(() => () => {
    if (peekTimer.current) clearTimeout(peekTimer.current)
  }, [])

  useEffect(() => {
    if (ready) send('night')
  }, [ready])

  useMessage('night', data => {
    if (data) setNight(data as { active: boolean; clockOnly: boolean })
  })

  // any button press also peeks
  useEffect(() => {
    if (!night.active || !night.clockOnly || peeking) return
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation()
      e.preventDefault()
      peek()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [night.active, night.clockOnly, peeking])

  if (!night.active || !night.clockOnly || peeking) return null

  return (
    <div className={styles.night} onPointerDown={peek}>
      <p className={`${styles.time} tnum`}>{time?.time}</p>
      <p className={styles.date}>{time?.date}</p>
    </div>
  )
}

export default NightClock
