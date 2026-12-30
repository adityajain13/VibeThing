import React, { useEffect, useRef } from 'react'

import Button from './Button.js'
import styles from './ui.module.css'

interface SheetProps {
  open: boolean
  title: string
  onClose: () => void
  width?: number
  height?: number
  children: React.ReactNode
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/**
 * Focus moves into the sheet when it opens and back to what had it when it closes.
 * Escape closes it. Used by every sheet, and by Customize in its modal form.
 */
export function useSheetFocus(open: boolean, box: React.RefObject<HTMLElement | null>, onClose: () => void) {
  // the handler should always see the latest close, without re-subscribing
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    const first = box.current?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? box.current)?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      before?.focus?.()
    }
  }, [open])
}

/** A centred panel over a dimmed page. Mounted only while open, so its contents reset on close */
const Sheet: React.FC<SheetProps> = ({ open, title, onClose, width = 600, height = 520, children }) => {
  const box = useRef<HTMLDivElement>(null)
  useSheetFocus(open, box, onClose)

  if (!open) return null

  return (
    <div
      className={styles.backdrop}
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={styles.sheet}
        style={{ width: `min(${width}px, calc(100vw - 32px))`, height: `min(${height}px, calc(100vh - 88px))` }}
      >
        <header className={styles.sheetHeader}>
          <h2>{title}</h2>
          <Button variant="icon" icon="close" aria-label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </div>
  )
}

export default Sheet
