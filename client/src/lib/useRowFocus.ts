import { useEffect } from 'react'
import type { RefObject } from 'react'

/**
 * Knob (wheel) and arrow focus among the [data-item] children of a row,
 * wrapping at either end. Focusing the row itself focuses its first item.
 */
export function useRowFocus(rowRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const row = rowRef.current
    if (!row) return

    const items = () =>
      Array.from(row.children).filter(
        (el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-item')
      )

    const step = (dir: number) => {
      const list = items()
      if (list.length === 0) return
      const at = list.indexOf(document.activeElement as HTMLElement)
      if (at < 0) return list[dir > 0 ? 0 : list.length - 1].focus()
      list[(at + dir + list.length) % list.length].focus()
    }

    const inRow = () => row.contains(document.activeElement)

    const onKey = (e: KeyboardEvent) => {
      if (!inRow()) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        step(-1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        step(1)
      }
    }

    const onWheel = (e: WheelEvent) => {
      if (e.deltaX === 0 || !inRow()) return
      e.preventDefault()
      step(e.deltaX > 0 ? 1 : -1)
    }

    const onFocus = (e: FocusEvent) => {
      if (e.target === row) step(1)
    }

    row.addEventListener('keydown', onKey)
    row.addEventListener('focus', onFocus)
    document.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      row.removeEventListener('keydown', onKey)
      row.removeEventListener('focus', onFocus)
      document.removeEventListener('wheel', onWheel)
    }
  }, [rowRef])
}
