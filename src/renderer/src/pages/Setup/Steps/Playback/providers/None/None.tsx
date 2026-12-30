import React from 'react'
import styles from './None.module.css'

interface NoneProps {
  onStepComplete: () => void
}

const None: React.FC<NoneProps> = ({ onStepComplete }) => {
  return (
    <div className={styles.none}>
      <p>This will simply disable media feedback on VibeThing.</p>
      <div className={styles.buttons}>
        <button data-type="primary" onClick={onStepComplete}>Continue</button>
      </div>
    </div>
  )
}

export default None
