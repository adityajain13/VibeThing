import React, { useEffect, useState } from 'react'

import Button from '@/ui/Button.js'
import Field from '@/ui/Field.js'
import Switch from '@/ui/Switch.js'
import StatusLine, { type Tone } from '@/ui/StatusLine.js'
import ui from '@/ui/ui.module.css'
import { useDevMode } from '@/hooks/useDevMode.js'
import { useSetting } from '@/hooks/useSetting.js'

import LogsSection from './LogsSection.js'
import styles from './Settings.module.css'

// a patch as the main process lists it
interface PatchInfo {
  name: string
  description: string
  installed: boolean
}

const PATCH_TITLES: Record<string, string> = { usb: 'USB fix' }

const MIN_PORT = 1024
const MAX_PORT = 65535

/** Developer-only: turn developer mode off, the server port, the USB fix, and the logs */
const AdvancedSection: React.FC = () => {
  const [, setDevMode] = useDevMode()
  const [storedPort, setStoredPort, portLoaded] = useSetting<number | null>('port', null)

  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null)

  useEffect(() => {
    if (portLoaded) setDraft(storedPort?.toString() ?? '')
    // only the first value fills the box; after that the box is what the user types
  }, [portLoaded])

  useEffect(() => {
    if (!notice || notice.tone === 'busy') return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  function applyPort() {
    const text = draft.trim()

    if (text === '') {
      if (storedPort !== null) setStoredPort(null)
      return setNotice({ tone: 'ok', text: 'Port changed and server restarted.' })
    }

    const port = Number(text)
    if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT)
      return setNotice({ tone: 'error', text: `Use a port from ${MIN_PORT} to ${MAX_PORT}.` })
    if (port === storedPort) return setNotice(null)

    window.api.isPortOpen(port).then(free => {
      if (!free) return setNotice({ tone: 'error', text: 'That port is in use. Choose another one.' })
      setStoredPort(port)
      setNotice({ tone: 'ok', text: 'Port changed and server restarted.' })
    })
  }

  if (!portLoaded) return null

  return (
    <div className={styles.rows}>
      <Field
        label="Developer mode"
        htmlFor="developer-mode"
        description="Shows the developer menu and the logs. Turn it off to hide them."
      >
        <Switch id="developer-mode" value={true} onChange={on => !on && setDevMode(false)} />
      </Field>

      <Field
        label="Server port"
        htmlFor="server-port"
        stacked
        description={`The port the server listens on, from ${MIN_PORT} to ${MAX_PORT}. Leave it empty for a random free port.`}
      >
        <div className={ui.inputRow}>
          <input
            id="server-port"
            type="text"
            inputMode="numeric"
            placeholder="Random"
            value={draft}
            onChange={e => setDraft(e.target.value.replace(/\D/g, '').slice(0, 5))}
            onKeyDown={e => e.key === 'Enter' && applyPort()}
          />
          <Button variant="primary" onClick={applyPort}>
            Change
          </Button>
        </div>
        {notice ? <StatusLine tone={notice.tone}>{notice.text}</StatusLine> : null}
      </Field>

      <PatchesField />
      <LogsSection />
    </div>
  )
}

/** Device patches. The USB fix needs a CarThing connected to see and install it */
const PatchesField: React.FC = () => {
  const [patches, setPatches] = useState<PatchInfo[] | false | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  async function load() {
    setPatches(await window.api.getPatches())
  }

  useEffect(() => {
    load()
    const off = window.api.on('carThingState', s => {
      if (s === 'ready') load()
      else setPatches(false)
    })
    return off
  }, [])

  async function apply(name: string) {
    setBusy(name)
    await window.api.applyPatch(name)
    setBusy(null)
    load()
  }

  if (patches === null) return null

  if (patches === false)
    return (
      <div className={ui.field}>
        <StatusLine tone="info">Connect your CarThing to see and install its fixes.</StatusLine>
      </div>
    )

  return (
    <>
      {patches.map(patch => (
        <Field key={patch.name} label={PATCH_TITLES[patch.name] ?? patch.name} description={patch.description}>
          {busy === patch.name ? (
            <StatusLine tone="busy">Installing...</StatusLine>
          ) : patch.installed ? (
            <StatusLine tone="ok">Installed</StatusLine>
          ) : (
            <Button variant="primary" onClick={() => apply(patch.name)}>
              Install
            </Button>
          )}
        </Field>
      ))}
    </>
  )
}

export default AdvancedSection
