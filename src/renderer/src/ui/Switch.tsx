import React, { useId } from 'react'

import styles from './ui.module.css'

interface SwitchProps {
  value: boolean
  onChange: (value: boolean) => void
  label?: string
  id?: string
  disabled?: boolean
}

/** A controlled on/off switch. Give it a label when no visible label is tied to it */
const Switch: React.FC<SwitchProps> = ({ value, onChange, label, id, disabled }) => {
  const generated = useId()
  const inputId = id ?? generated
  return (
    <label className={styles.switch} data-disabled={disabled || undefined}>
      <input
        id={inputId}
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={value}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
      />
      <span className={styles.track} aria-hidden="true">
        <span className={styles.knob} />
      </span>
    </label>
  )
}

export default Switch
