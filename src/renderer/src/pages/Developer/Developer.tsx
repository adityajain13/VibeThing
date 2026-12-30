import React, { useEffect, useState } from 'react'

import Sheet from '@/ui/Sheet.js'
import Button from '@/ui/Button.js'
import StatusLine, { type Tone } from '@/ui/StatusLine.js'
import { closeSheet, goSetup } from '@/app/nav.js'
import { useCarThing, type CarThingState } from '@/hooks/useCarThing.js'

import styles from './Developer.module.css'

interface ServerInfo {
  running: boolean
  port: number | null
}

type Confirm = 'restore' | 'restart' | null

const CUSTOM_CLIENT_ERRORS: Record<string, string> = {
  extract_failed: 'VibeThing couldn’t unpack the custom client.',
  invalid_custom_client:
    'That zip doesn’t hold a client. Its index.html must be at the top level of the zip.'
}

const STATE_TEXT: Record<CarThingState, string> = {
  unknown: 'Looking for the CarThing',
  not_found: 'CarThing not found',
  not_installed: 'VibeThing isn’t on the CarThing',
  installing: 'Installing VibeThing on the CarThing',
  ready: 'CarThing is ready'
}

const STATE_TONE: Record<CarThingState, Tone> = {
  unknown: 'info',
  not_found: 'error',
  not_installed: 'info',
  installing: 'info',
  ready: 'ok'
}

interface DeveloperProps {
  open: boolean
}

/** Tools for working on the CarThing side. Only reachable in developer mode */
const Developer: React.FC<DeveloperProps> = ({ open }) => {
  const carThing = useCarThing()
  const [server, setServer] = useState<ServerInfo | null>(null)
  const [hasCustom, setHasCustom] = useState(false)
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [busy, setBusy] = useState(false)

  const canTouchDevice = carThing === 'ready' || carThing === 'not_installed'

  async function refreshCustom() {
    setHasCustom(await window.api.hasCustomClient())
  }

  useEffect(() => {
    if (!open) return
    setConfirm(null)
    setNotice(null)
    window.api.getServerInfo().then(setServer)
    refreshCustom()
  }, [open])

  useEffect(() => {
    return window.api.on('serverStatus', s => setServer(s as ServerInfo))
  }, [])

  // runs one device action, shows the outcome, and locks the buttons meanwhile
  async function run(doneText: string, action: () => Promise<unknown>) {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      setNotice({ tone: 'ok', text: doneText })
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  async function installAgain() {
    setBusy(true)
    setNotice(null)
    const res = await window.api.installApp()
    setBusy(false)
    if (res === true) setNotice({ tone: 'ok', text: 'VibeThing installed on the CarThing.' })
    else setNotice({ tone: 'error', text: res })
  }

  async function importCustom() {
    setBusy(true)
    setNotice(null)
    const res = await window.api.importCustomClient()
    setBusy(false)
    if (typeof res === 'string') return setNotice({ tone: 'error', text: CUSTOM_CLIENT_ERRORS[res] ?? res })
    if (res === true) setNotice({ tone: 'ok', text: 'Custom client installed.' })
    refreshCustom()
  }

  async function removeCustom() {
    await run('Custom client removed.', () => window.api.removeCustomClient())
    refreshCustom()
  }

  return (
    <Sheet open={open} title="Developer menu" width={560} height={600} onClose={closeSheet}>
      <div className={styles.body}>
        <section className={styles.section} aria-labelledby="dev-carthing">
          <h3 id="dev-carthing">CarThing</h3>
          <StatusLine tone={STATE_TONE[carThing]}>{STATE_TEXT[carThing]}</StatusLine>
          <div className={styles.actions}>
            <Button icon="download" disabled={!canTouchDevice || busy} onClick={installAgain}>
              Install again
            </Button>
            {hasCustom ? (
              <Button variant="delete" icon="brush" disabled={!canTouchDevice || busy} onClick={removeCustom}>
                Remove custom client
              </Button>
            ) : (
              <Button icon="brush" disabled={!canTouchDevice || busy} onClick={importCustom}>
                Install custom client
              </Button>
            )}
            <Button variant="delete" icon="settings_backup_restore" disabled={!canTouchDevice || busy} onClick={() => setConfirm('restore')}>
              Restore
            </Button>
            <Button icon="refresh" disabled={!canTouchDevice || busy} onClick={() => setConfirm('restart')}>
              Restart
            </Button>
          </div>

          {confirm === 'restore' ? (
            <Confirm
              text="Restore the CarThing’s original software? VibeThing comes off it."
              action="Restore"
              onCancel={() => setConfirm(null)}
              onConfirm={() => {
                setConfirm(null)
                run('CarThing restored.', () => window.api.restoreCarThing())
              }}
            />
          ) : null}
          {confirm === 'restart' ? (
            <Confirm
              text="Restart the CarThing now? It reconnects on its own once it’s back."
              action="Restart"
              onCancel={() => setConfirm(null)}
              onConfirm={() => {
                setConfirm(null)
                run('Restart sent to the CarThing.', () => window.api.rebootCarThing())
              }}
            />
          ) : null}
          {notice ? <StatusLine tone={notice.tone}>{notice.text}</StatusLine> : null}
        </section>

        {server ? (
          <section className={styles.section} aria-labelledby="dev-server">
            <h3 id="dev-server">Server</h3>
            <StatusLine tone={server.running ? 'ok' : 'error'}>
              {server.running ? `Running on port ${server.port}` : 'Stopped'}
            </StatusLine>
            <div className={styles.actions}>
              <Button icon="play_arrow" disabled={server.running} onClick={() => window.api.startServer()}>
                Start
              </Button>
              <Button icon="block" disabled={!server.running} onClick={() => window.api.stopServer()}>
                Stop
              </Button>
            </div>
          </section>
        ) : null}

        <footer className={styles.footer}>
          <Button icon="tune" onClick={() => goSetup()}>
            Open setup
          </Button>
          <Button icon="build" onClick={() => window.api.openDevTools()}>
            Open dev tools
          </Button>
        </footer>
      </div>
    </Sheet>
  )
}

// a confirmation strip: the destructive button is only pressed here
const Confirm: React.FC<{ text: string; action: string; onCancel: () => void; onConfirm: () => void }> = ({
  text,
  action,
  onCancel,
  onConfirm
}) => (
  <div className={styles.confirm} role="group" aria-label="Confirm">
    <p>{text}</p>
    <div className={styles.actions}>
      <Button onClick={onCancel}>Cancel</Button>
      <Button variant="danger" onClick={onConfirm}>
        {action}
      </Button>
    </div>
  </div>
)

export default Developer
