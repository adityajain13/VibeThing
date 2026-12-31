import { useLayoutEffect, useRef, useState } from 'react'

import { send } from '@/lib/link.ts'
import { inkOn, rgbOf } from '@/lib/textSlots.ts'
import { useChoice, useColour, useOption, useSlider } from '@/lib/useOption.ts'

import styles from './UnreadPill.module.css'

export interface Unread {
  count: number
  senders: string[]
}

const SCROLL_PX_PER_SECOND = 45

/** How long the leaving animation in the stylesheet takes */
export const LEAVE_MS = 420

/** A colour as the r, g, b that rgba() wants */
const rgb = (colour: string, plain: string) =>
  colour === 'accent' ? 'var(--accent-rgb)' : colour[0] === '#' ? rgbOf(colour) : plain

/** How many messages wait, and from whom. The names scroll when they don't fit. A tap clears it. */
const UnreadPill: React.FC<{ unread: Unread; leaving: boolean }> = ({ unread, leaving }) => {
  const names = unread.senders.join(', ')
  // with both switched off there would be nothing to see, so the number stays
  const showNames = useOption('unread', 'showNames')
  const showCount = useOption('unread', 'showCount') || !showNames
  const mayScroll = useOption('unread', 'scroll')
  const align = useChoice('unread', 'align')
  const glass = useSlider('unread', 'glass') / 100
  const width = useSlider('unread', 'width')
  const speed = useSlider('unread', 'speed') / 100
  const circle = useColour('unread', 'circle')
  const number = useColour('unread', 'number')
  const text = useColour('unread', 'text')
  const tint = useColour('unread', 'tint')

  const onCircle = circle === 'accent' ? '#000000' : circle === 'glass' ? '#ffffff' : inkOn(circle)
  const look = {
    maxWidth: `${width}%`,
    '--tint': rgb(tint, '255, 255, 255'),
    '--glass': glass,
    '--circle': circle === 'glass' ? 'rgba(255, 255, 255, 0.2)' : `rgb(${rgb(circle, '')})`,
    '--number': number === 'auto' ? onCircle : `rgb(${rgb(number, '')})`,
    '--names': `rgb(${rgb(text, '255, 255, 255')})`
  } as React.CSSProperties
  // the circle bounces when a message is added, not when the pill itself appears
  const [seen, setSeen] = useState({ count: unread.count, bumps: 0 })
  if (seen.count !== unread.count) {
    setSeen({ count: unread.count, bumps: unread.count > seen.count ? seen.bumps + 1 : seen.bumps })
  }
  const pillRef = useRef<HTMLButtonElement>(null)
  const countRef = useRef<HTMLSpanElement>(null)
  const windowRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  const [scroll, setScroll] = useState<number | null>(null)

  // after every render: the room changes with the tabs, the clock and the text size
  useLayoutEffect(() => {
    // shut, the pill is just its circle, whose size follows the number and the text size
    const circleWidth = countRef.current?.offsetWidth
    if (circleWidth) pillRef.current?.style.setProperty('--closed', `${circleWidth + 10}px`)
    const room = windowRef.current?.clientWidth
    const needed = textRef.current?.offsetWidth
    const next = mayScroll && room && needed && needed > room + 1 ? needed : null
    if (next !== scroll) setScroll(next)
  })

  return (
    <div className={styles.area} data-align={align}>
      <button
        ref={pillRef}
        className={styles.pill}
        data-names={showNames}
        data-leaving={leaving}
        disabled={leaving}
        style={look}
        onClick={() => send('unread', undefined, 'clear')}
        aria-label={`${unread.count} unread from ${names}. Tap to clear`}
      >
        {showCount && (
          <span key={seen.bumps} ref={countRef} className={`${styles.count} tnum`} data-bump={seen.bumps > 0}>
            {unread.count > 99 ? '99+' : unread.count}
          </span>
        )}
        {showNames && <span className={styles.window} data-scroll={scroll !== null} ref={windowRef}>
          <span
            // a new list starts from its first name
            key={names}
            className={styles.names}
            data-scroll={scroll !== null}
            style={scroll !== null ? { animationDuration: `${Math.max(6, scroll / SCROLL_PX_PER_SECOND) / speed}s` } : undefined}
          >
            <span className={styles.copy}>
              <span ref={textRef}>{names}</span>
            </span>
            {scroll !== null && <span className={styles.copy}>{names}</span>}
          </span>
        </span>}
      </button>
    </div>
  )
}

export default UnreadPill
