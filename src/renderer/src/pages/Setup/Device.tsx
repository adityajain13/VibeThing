import React, { useEffect, useState } from 'react'

import Button from '@/ui/Button.js'
import StatusLine from '@/ui/StatusLine.js'
import { describeError } from './errors.js'

import styles from './Setup.module.css'

interface DeviceProps {
  onBack: () => void
  onNext: () => void
}

type Find = { status: 'idle' | 'finding' | 'found' | 'missing' } | { status: 'error'; message: string }

const Device: React.FC<DeviceProps> = ({ onBack, onNext }) => {
  const [find, setFind] = useState<Find>({ status: 'idle' })

  async function look() {
    setFind({ status: 'finding' })
    try {
      const result = await window.api.findCarThing()
      if (result === true) return setFind({ status: 'found' })
      if (result === false) return setFind({ status: 'missing' })
      setFind({ status: 'error', message: describeError(result) })
    } catch (err) {
      setFind({ status: 'error', message: describeError(err instanceof Error ? err.message : String(err)) })
    }
  }

  useEffect(() => {
    // already connected and flashed: nothing to look for
    look()
  }, [])

  const found = find.status === 'found'

  return (
    <section className={styles.step}>
      <h1>Get the device ready</h1>
      <p>
        Flash the CarThing with the Thing Labs 8.9.2 image. ThingFlash walks you through the flash step by step.
      </p>
      <a
        className={styles.linkButton}
        href="https://github.com/BluDood/ThingFlash/releases/latest"
        target="_blank"
        rel="noreferrer"
      >
        <span className="material-icons" aria-hidden="true">open_in_new</span>
        Download ThingFlash
      </a>
      <p>When the flash is done, connect the CarThing with a USB cable, then press Find CarThing.</p>

      <div className={styles.statusSlot}>
        {find.status === 'finding' ? <StatusLine tone="busy">Looking for the CarThing...</StatusLine> : null}
        {found ? <StatusLine tone="ok">CarThing found.</StatusLine> : null}
        {find.status === 'missing' ? (
          <StatusLine tone="error">No CarThing found. Check the USB cable and that the flash finished.</StatusLine>
        ) : null}
        {find.status === 'error' ? <StatusLine tone="error">{find.message}</StatusLine> : null}
      </div>

      <footer className={styles.footer}>
        <Button onClick={onBack} icon="arrow_back">
          Back
        </Button>
        <div className={styles.actions}>
          {found ? (
            <Button variant="primary" icon="arrow_forward" onClick={onNext}>
              Continue
            </Button>
          ) : (
            <Button variant="primary" disabled={find.status === 'finding'} onClick={look}>
              Find CarThing
            </Button>
          )}
        </div>
      </footer>
    </section>
  )
}

export default Device
