import React, { useState } from 'react'

import Button from '@/ui/Button.js'

import styles from './Setup.module.css'

interface DoneProps {
  onBack: () => void
  onFinish: () => Promise<void>
}

const Done: React.FC<DoneProps> = ({ onBack, onFinish }) => {
  const [busy, setBusy] = useState(false)

  async function finish() {
    setBusy(true)
    await onFinish()
  }

  return (
    <section className={styles.step}>
      <h1>Setup complete</h1>
      <p>VibeThing is ready. Connect the CarThing any time, and use Customize to choose what each screen shows.</p>

      <footer className={styles.footer}>
        <Button onClick={onBack} icon="arrow_back">
          Back
        </Button>
        <div className={styles.actions}>
          <Button variant="primary" disabled={busy} onClick={finish}>
            Finish
          </Button>
        </div>
      </footer>
    </section>
  )
}

export default Done
