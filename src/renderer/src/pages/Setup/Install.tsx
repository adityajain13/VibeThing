import React, { useEffect, useState } from 'react'

import Button from '@/ui/Button.js'
import StatusLine from '@/ui/StatusLine.js'
import { describeError } from './errors.js'

import styles from './Setup.module.css'

interface InstallProps {
  onBack: () => void
  onNext: () => void
}

type InstallState = { status: 'idle' | 'installing' | 'done' } | { status: 'error'; message: string }

const Install: React.FC<InstallProps> = ({ onBack, onNext }) => {
  const [install, setInstall] = useState<InstallState>({ status: 'idle' })

  async function run() {
    setInstall({ status: 'installing' })
    try {
      const result = await window.api.installApp()
      if (result === true) return setInstall({ status: 'done' })
      setInstall({ status: 'error', message: describeError(result) })
    } catch (err) {
      setInstall({ status: 'error', message: describeError(err instanceof Error ? err.message : String(err)) })
    }
  }

  useEffect(() => {
    // installed on an earlier run: go straight to done
    window.api.findSetupCarThing().then(state => {
      if (state === 'ready') setInstall({ status: 'done' })
    })
  }, [])

  const done = install.status === 'done'

  return (
    <section className={styles.step}>
      <h1>Install VibeThing</h1>
      <p>VibeThing is copied onto the CarThing using its shell access.</p>
      <p>
        The original Spotify app stays on the CarThing. VibeThing is mounted over it, and Restore brings the
        original back at any time.
      </p>

      <div className={styles.statusSlot}>
        {install.status === 'installing' ? <StatusLine tone="busy">Installing...</StatusLine> : null}
        {done ? <StatusLine tone="ok">VibeThing is on the CarThing.</StatusLine> : null}
        {install.status === 'error' ? <StatusLine tone="error">{install.message}</StatusLine> : null}
      </div>

      <footer className={styles.footer}>
        <Button onClick={onBack} icon="arrow_back">
          Back
        </Button>
        <div className={styles.actions}>
          {done ? (
            <Button variant="primary" icon="arrow_forward" onClick={onNext}>
              Continue
            </Button>
          ) : (
            <Button variant="primary" disabled={install.status === 'installing'} onClick={run}>
              {install.status === 'error' ? 'Try again' : 'Install'}
            </Button>
          )}
        </div>
      </footer>
    </section>
  )
}

export default Install
