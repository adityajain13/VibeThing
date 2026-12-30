import { useRef } from 'react'

import { send } from '@/lib/link.ts'
import { useRowFocus } from '@/lib/useRowFocus.ts'

import BaseWidget from '../BaseWidget/BaseWidget.tsx'

import styles from './Controls.module.css'

const Controls: React.FC = () => {
  const rowRef = useRef<HTMLDivElement>(null)
  useRowFocus(rowRef)

  const lock = () => send('lock')

  return (
    <BaseWidget className={styles.controls} ref={rowRef}>
      <div
        className={styles.control}
        tabIndex={-1}
        data-item
        data-type="lock"
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.stopPropagation()
            lock()
          }
        }}
        onClick={lock}
      >
        <span className="material-icons">lock</span>
        <p>Lock</p>
      </div>
    </BaseWidget>
  )
}

export default Controls
