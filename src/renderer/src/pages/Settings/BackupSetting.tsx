import React, { useState } from 'react'

import Button from '@/ui/Button.js'
import Field from '@/ui/Field.js'
import StatusLine from '@/ui/StatusLine.js'

/** Export and import of everything except the Spotify login */
const BackupSetting: React.FC = () => {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  async function run(kind: 'export' | 'import') {
    setBusy(true)
    setStatus(null)
    const res = kind === 'export' ? await window.api.exportSettings() : await window.api.importSettings()
    setBusy(false)
    if (!res.ok) {
      if (!res.canceled) setStatus({ type: 'error', message: res.error ?? 'Something went wrong.' })
      return
    }
    setStatus({
      type: 'success',
      message:
        kind === 'export'
          ? `Saved ${res.count} settings to ${'path' in res ? res.path : 'file'}`
          : `Imported ${res.count} settings and sent them to your CarThing.`
    })
  }

  return (
    <Field
      label="Back up settings"
      stacked
      description="Screens, buttons, macros, appearance, app shortcuts, weather, calendars and the screensaver image. Your Spotify login isn’t included."
    >
      <div style={{ display: 'flex', gap: 8 }}>
        <Button disabled={busy} icon="file_download" onClick={() => run('export')}>
          Export
        </Button>
        <Button disabled={busy} icon="file_upload" onClick={() => run('import')}>
          Import
        </Button>
      </div>
      {status ? <StatusLine tone={status.type === 'success' ? 'ok' : 'error'}>{status.message}</StatusLine> : null}
    </Field>
  )
}

export default BackupSetting
