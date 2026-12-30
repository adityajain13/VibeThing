import React, { useEffect, useState } from 'react'

import Button from '@/ui/Button.js'
import Field from '@/ui/Field.js'
import StatusLine, { type Tone } from '@/ui/StatusLine.js'
import Switch from '@/ui/Switch.js'
import { useUpdateState, type UpdateState } from '@/hooks/useUpdateState.js'

function updateMessage(s: UpdateState, currentVersion: string | null): string {
  switch (s.status) {
    case 'checking':
      return 'Checking for updates...'
    case 'current':
      return currentVersion
        ? `You have the latest version (${currentVersion})`
        : 'You have the latest version'
    case 'downloading':
      return `Downloading ${s.version} (${s.percent ?? 0}%)`
    case 'ready':
      return `Version ${s.version} is ready. Restart to finish.`
    case 'available':
      return `Version ${s.version} is available`
    case 'error':
      return `Could not check for updates: ${s.error ?? 'unknown error'}`
    default:
      return ''
  }
}

function toneFor(s: UpdateState): Tone {
  switch (s.status) {
    case 'checking':
    case 'downloading':
      return 'busy'
    case 'current':
    case 'ready':
      return 'ok'
    case 'error':
      return 'error'
    default:
      return 'info'
  }
}

/** An installed copy downloads and installs updates itself; a portable copy only says where to get them */
const UpdateSetting: React.FC = () => {
  const update = useUpdateState()
  const [autoUpdate, setAutoUpdate] = useState<boolean | null>(null)
  const [currentVersion, setCurrentVersion] = useState<string | null>(null)

  useEffect(() => {
    // on by default: only an explicit false turns automatic checks off
    window.api.getStorageValue('autoUpdate').then(value => setAutoUpdate(value !== false))
    window.api.getVersion().then(setCurrentVersion)
  }, [])

  if (!update || autoUpdate === null) return null

  const busy = update.status === 'checking' || update.status === 'downloading'
  const ready = update.status === 'ready'
  const available = update.status === 'available'
  const message = updateMessage(update, currentVersion)

  return (
    <>
      <Field
        label={update.canInstall ? 'Install updates automatically' : 'Check for updates automatically'}
        htmlFor="auto-update"
        description={
          update.canInstall
            ? 'Downloads new versions in the background and installs them when VibeThing restarts.'
            : 'Checks for new versions in the background and tells you when one is available.'
        }
      >
        <Switch
          id="auto-update"
          value={autoUpdate}
          onChange={value => {
            setAutoUpdate(value)
            window.api.setStorageValue('autoUpdate', value)
          }}
        />
      </Field>
      <Field label="Updates" description={message ? <StatusLine tone={toneFor(update)}>{message}</StatusLine> : undefined}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <Button disabled={busy || ready} icon="refresh" onClick={() => window.api.checkUpdate()}>
            Check for updates
          </Button>
          {ready && (
            <Button variant="primary" icon="restart_alt" onClick={() => window.api.installUpdate()}>
              Restart now
            </Button>
          )}
          {available && (
            <Button variant="primary" icon="open_in_new" onClick={() => window.api.openUpdatePage()}>
              Get it
            </Button>
          )}
        </div>
      </Field>
    </>
  )
}

export default UpdateSetting
