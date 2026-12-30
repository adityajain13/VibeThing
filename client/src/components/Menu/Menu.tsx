import { useEffect, useRef, useState } from 'react'

import { setCover, showBusy } from '@/lib/overlay.ts'
import { send, useLink } from '@/lib/link.ts'

import styles from './Menu.module.css'

type ItemId = 'restore' | 'sleep' | 'restart'

interface Item {
  id: ItemId
  label: string
  icon: string
  /** Needs a second press, so a stray knob turn can't restore or restart */
  confirm: boolean
  danger?: boolean
}

const ITEMS: Item[] = [
  { id: 'restore', label: 'Restore', icon: 'settings_backup_restore', confirm: true, danger: true },
  { id: 'sleep', label: 'Sleep', icon: 'bedtime', confirm: false },
  { id: 'restart', label: 'Restart', icon: 'restart_alt', confirm: true }
]

const SLEEP_INDEX = ITEMS.findIndex(i => i.id === 'sleep')
const CONFIRM_MS = 3000

function run(item: Item) {
  if (item.id === 'sleep') return send('sleep')
  if (item.id === 'restore') {
    showBusy('Restoring...')
    return send('restore')
  }
  showBusy('Restarting...')
  send('reboot')
}

/** The hardware menu (the m key): restore, sleep, restart. Above the screens, below the screensaver. */
const Menu: React.FC = () => {
  const { ready } = useLink()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(SLEEP_INDEX)
  const [pending, setPending] = useState<ItemId | null>(null)

  // the document listeners are added once, so they always call this render's handler
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  const onWheel = useRef<(e: WheelEvent) => void>(() => {})

  function move(dir: number) {
    setPending(null)
    setIndex(i => (i + dir + ITEMS.length) % ITEMS.length)
  }

  function activate(i: number) {
    const item = ITEMS[i]
    if (!ready) return
    if (item.confirm && pending !== item.id) return setPending(item.id)
    setPending(null)
    setOpen(false)
    run(item)
  }

  function toggle() {
    if (open) return setOpen(false)
    setIndex(SLEEP_INDEX)
    setPending(null)
    setOpen(true)
  }

  onKey.current = (e: KeyboardEvent) => {
    if (e.key === 'm') {
      ;(document.activeElement as HTMLElement | null)?.blur()
      return toggle()
    }
    if (!open) return
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      move(-1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      move(1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      activate(index)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  onWheel.current = (e: WheelEvent) => {
    if (!open || e.deltaX === 0) return
    e.preventDefault()
    move(e.deltaX > 0 ? 1 : -1)
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey.current(e)
    const wheel = (e: WheelEvent) => onWheel.current(e)
    document.addEventListener('keydown', key)
    document.addEventListener('wheel', wheel, { passive: false })
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('wheel', wheel)
    }
  }, [])

  useEffect(() => setCover('menu', open), [open])

  // an unconfirmed Restore or Restart lapses
  useEffect(() => {
    if (!pending) return
    const t = setTimeout(() => setPending(null), CONFIRM_MS)
    return () => clearTimeout(t)
  }, [pending])

  return (
    <div className={styles.menu} data-shown={open} onClick={e => e.target === e.currentTarget && setOpen(false)}>
      <div className={styles.panel}>
        {ITEMS.map((item, i) => (
          <button
            key={item.id}
            data-selected={index === i}
            data-pending={pending === item.id}
            disabled={!ready}
            onClick={() => {
              setIndex(i)
              activate(i)
            }}
          >
            <span className="material-icons" data-danger={item.danger === true}>
              {item.icon}
            </span>
            <p>{pending === item.id ? 'Press again' : item.label}</p>
          </button>
        ))}
      </div>
    </div>
  )
}

export default Menu
