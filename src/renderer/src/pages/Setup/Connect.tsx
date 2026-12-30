import React, { useEffect, useRef, useState } from 'react'

import Button from '@/ui/Button.js'
import StatusLine from '@/ui/StatusLine.js'

import styles from './Setup.module.css'

interface ConnectProps {
  onBack: () => void
  onNext: () => void
}

type Server = { status: 'starting' } | { status: 'running'; port: number | null } | { status: 'error'; message: string }

/** Starts the server on entering, and shows the result */
const Connect: React.FC<ConnectProps> = ({ onBack, onNext }) => {
  const [server, setServer] = useState<Server>({ status: 'starting' })
  // a second start while the first is running would only race it
  const starting = useRef(false)

  async function start() {
    if (starting.current) return
    starting.current = true
    setServer({ status: 'starting' })
    try {
      const info = await window.api.getServerInfo()
      if (!info.running) await window.api.startServer()
      const now = await window.api.getServerInfo()
      setServer({ status: 'running', port: now.port })
    } catch (err) {
      setServer({ status: 'error', message: err instanceof Error ? err.message : String(err) })
    } finally {
      starting.current = false
    }
  }

  useEffect(() => {
    start()
  }, [])

  const running = server.status === 'running'

  return (
    <section className={styles.step}>
      <h1>Start the server</h1>
      <p>You should now see a welcome screen on the CarThing. The server lets the CarThing reach this PC.</p>

      <div className={styles.statusSlot}>
        {server.status === 'starting' ? <StatusLine tone="busy">Starting the server...</StatusLine> : null}
        {server.status === 'running' ? (
          <StatusLine tone="ok">
            {server.port ? `Server is running on port ${server.port}.` : 'Server is running.'}
          </StatusLine>
        ) : null}
        {server.status === 'error' ? <StatusLine tone="error">{server.message}</StatusLine> : null}
      </div>

      <footer className={styles.footer}>
        <Button onClick={onBack} icon="arrow_back">
          Back
        </Button>
        <div className={styles.actions}>
          {server.status === 'error' ? (
            <Button variant="primary" onClick={start}>
              Try again
            </Button>
          ) : (
            <Button variant="primary" icon="arrow_forward" disabled={!running} onClick={onNext}>
              Continue
            </Button>
          )}
        </div>
      </footer>
    </section>
  )
}

export default Connect
