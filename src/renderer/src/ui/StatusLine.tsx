import React from 'react'

import Spinner from './Spinner.js'
import styles from './ui.module.css'

export type Tone = 'ok' | 'error' | 'info' | 'busy'

const ICONS: Record<Exclude<Tone, 'busy'>, string> = {
  ok: 'check_circle',
  error: 'error',
  info: 'info'
}

/** One line of feedback. Red only for errors */
const StatusLine: React.FC<{ tone: Tone; children: React.ReactNode }> = ({ tone, children }) => (
  <p className={styles.status} data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
    {tone === 'busy' ? <Spinner size={16} /> : <span className="material-icons" aria-hidden="true">{ICONS[tone]}</span>}
    <span>{children}</span>
  </p>
)

export default StatusLine
