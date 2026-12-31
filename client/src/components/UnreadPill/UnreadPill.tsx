import { useLayoutEffect, useRef, useState } from 'react'

import { send } from '@/lib/link.ts'

import styles from './UnreadPill.module.css'

export interface Unread {
  count: number
  senders: string[]
}

const SCROLL_PX_PER_SECOND = 45

/** How many messages wait, and from whom. The names scroll when they don't fit. A tap clears it. */
const UnreadPill: React.FC<{ unread: Unread }> = ({ unread }) => {
  const names = unread.senders.join(', ')
  const windowRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  const [scroll, setScroll] = useState<number | null>(null)

  // after every render: the room changes with the tabs, the clock and the text size
  useLayoutEffect(() => {
    if (!windowRef.current || !textRef.current) return
    const width = textRef.current.offsetWidth
    const next = width > windowRef.current.clientWidth + 1 ? width : null
    if (next !== scroll) setScroll(next)
  })

  return (
    <div className={styles.area}>
      <button
        className={styles.pill}
        onClick={() => send('unread', undefined, 'clear')}
        aria-label={`${unread.count} unread from ${names}. Tap to clear`}
      >
        <span className={`${styles.count} tnum`}>{unread.count > 99 ? '99+' : unread.count}</span>
        <span className={styles.window} data-scroll={scroll !== null} ref={windowRef}>
          <span
            // a new list starts from its first name
            key={names}
            className={styles.names}
            data-scroll={scroll !== null}
            style={scroll !== null ? { animationDuration: `${Math.max(6, scroll / SCROLL_PX_PER_SECOND)}s` } : undefined}
          >
            <span className={styles.copy}>
              <span ref={textRef}>{names}</span>
            </span>
            {scroll !== null && <span className={styles.copy}>{names}</span>}
          </span>
        </span>
      </button>
    </div>
  )
}

export default UnreadPill
