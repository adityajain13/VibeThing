import React from 'react'

import styles from './ui.module.css'

interface FieldProps {
  label: string
  htmlFor?: string
  description?: React.ReactNode
  /** stacked puts the control under the text, for inputs */
  stacked?: boolean
  children?: React.ReactNode
}

/** A label, an optional note, and the control for one setting */
const Field: React.FC<FieldProps> = ({ label, htmlFor, description, stacked, children }) => (
  <div className={styles.field} data-stacked={stacked || undefined}>
    <div className={styles.fieldText}>
      {htmlFor ? (
        <label className={styles.label} htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <p className={styles.label}>{label}</p>
      )}
      {description ? <div className={styles.note}>{description}</div> : null}
    </div>
    {children ? <div className={styles.control}>{children}</div> : null}
  </div>
)

export default Field
