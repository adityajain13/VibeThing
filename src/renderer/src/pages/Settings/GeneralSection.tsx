import React from 'react'

import Button from '@/ui/Button.js'
import Field from '@/ui/Field.js'
import Switch from '@/ui/Switch.js'
import { goSetup } from '@/app/nav.js'
import { useSetting } from '@/hooks/useSetting.js'

import UpdateSetting from './UpdateSetting.js'
import BackupSetting from './BackupSetting.js'
import styles from './Settings.module.css'

const SOURCE_NAMES: Record<string, string> = { native: 'Windows', spotify: 'Spotify', none: 'None' }

const GeneralSection: React.FC = () => {
  const [install, setInstall, loaded] = useSetting('installAutomatically', false)
  const [source, , sourceLoaded] = useSetting<string | null>('playbackHandler', null)

  if (!loaded || !sourceLoaded) return null

  return (
    <div className={styles.rows}>
      <Field
        label="Install automatically"
        htmlFor="install-automatically"
        description="Puts VibeThing on the CarThing whenever it is connected."
      >
        <Switch id="install-automatically" value={install} onChange={setInstall} />
      </Field>
      <Field
        label="Music source"
        description={`Now: ${source ? (SOURCE_NAMES[source] ?? source) : 'not chosen'}. Choose it again any time.`}
      >
        <Button onClick={() => goSetup('music')}>Change</Button>
      </Field>
      <UpdateSetting />
      <BackupSetting />
      <Field
        label="Quit VibeThing"
        description="Fully exit instead of staying in the tray. The CarThing loses its connection until you open VibeThing again."
      >
        <Button icon="power_settings_new" onClick={() => window.api.quitApp()}>
          Quit
        </Button>
      </Field>
    </div>
  )
}

export default GeneralSection
