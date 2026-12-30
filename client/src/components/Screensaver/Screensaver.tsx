import { useEffect, useState } from 'react'

import type { SleepState } from '@/contexts/SleepContext.tsx'

import { send, useLink, useMessage } from '@/lib/link.ts'
import { ServerTime, useServerTime } from '@/lib/useServerTime.ts'

import styles from './Screensaver.module.css'

const CACHE_KEY = 'screensaver'
const OLD_CACHE_KEY = 'cachedScreensaverImage'
const MAX_CACHE = 2 * 1024 * 1024

function isImage(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:image/')
}

function readCache(): string | null {
  try {
    return localStorage.getItem(CACHE_KEY)
  } catch {
    return null
  }
}

function writeCache(image: string | null) {
  try {
    if (image && image.length < MAX_CACHE) localStorage.setItem(CACHE_KEY, image)
    else localStorage.removeItem(CACHE_KEY)
  } catch {
    /* storage full or blocked: the picture still shows this session */
  }
}

/** Minutes past midnight from the desktop's "h:mm" string */
function minutesOf(time: string | undefined) {
  const [h, m] = (time ?? '').match(/\d+/g) ?? []
  return Number(h ?? 0) * 60 + Number(m ?? 0)
}

/** Moves a little every minute so the same pixels never stay lit */
function Clock({ time }: { time: ServerTime | null }) {
  const mins = minutesOf(time?.time)
  const dx = ((mins * 13) % 61) - 30
  const dy = ((mins * 7) % 41) - 20
  return (
    <>
      <div className={styles.glow} />
      <div className={styles.drift} style={{ transform: `translate(${dx}px, ${dy}px)` }}>
        <p className={`${styles.clock} tnum`}>{time?.time}</p>
        <p className={styles.date}>{time?.date}</p>
      </div>
    </>
  )
}

interface ScreensaverProps {
  type: SleepState
}

/**
 * Full-screen cover while the screen sleeps. 'screensaver' shows the
 * desktop's picture, or a drifting clock; 'sleep' is plain black.
 */
const Screensaver: React.FC<ScreensaverProps> = ({ type }) => {
  const { ready } = useLink()
  const time = useServerTime()
  const [image, setImage] = useState<string | null>(readCache)

  useEffect(() => {
    try {
      localStorage.removeItem(OLD_CACHE_KEY)
    } catch {
      /* ignore */
    }
  }, [])

  // asked once per connection
  useEffect(() => {
    if (ready) send('screensaver', undefined, 'getImage')
  }, [ready])

  useMessage('screensaver', (data, action) => {
    if (action === 'image') {
      const next = (data as { image?: unknown } | null)?.image
      if (!isImage(next)) return
      setImage(next)
      writeCache(next)
    } else if (action === 'update') {
      send('screensaver', undefined, 'getImage')
    } else if (action === 'removed') {
      setImage(null)
      writeCache(null)
    }
  })

  return (
    <div className={styles.screensaver} data-active={type !== 'off'} data-mode={type}>
      {image ? <div className={styles.picture} style={{ backgroundImage: `url(${image})` }} /> : <Clock time={time} />}
    </div>
  )
}

export default Screensaver
