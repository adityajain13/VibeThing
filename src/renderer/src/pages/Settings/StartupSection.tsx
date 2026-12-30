import React from 'react'

import Field from '@/ui/Field.js'
import Switch from '@/ui/Switch.js'
import { useSetting } from '@/hooks/useSetting.js'

import styles from './Settings.module.css'

const StartupSection: React.FC = () => {
  const [onStartup, setOnStartup, loaded] = useSetting('launchOnStartup', false)
  const [inTray, setInTray] = useSetting('launchMinimized', false)

  if (!loaded) return null

  return (
    <div className={styles.rows}>
      <Field
        label="Launch on startup"
        htmlFor="launch-on-startup"
        description="Starts VibeThing when you sign in. The server starts with it."
      >
        <Switch id="launch-on-startup" value={onStartup} onChange={setOnStartup} />
      </Field>
      <Field
        label="Start in the tray"
        htmlFor="start-in-tray"
        description="Starts VibeThing in the system tray instead of showing the window."
      >
        <Switch id="start-in-tray" value={inTray} onChange={setInTray} />
      </Field>
    </div>
  )
}

export default StartupSection
