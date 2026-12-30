import React from 'react'

import Button from '@/ui/Button.js'
import { openSheet, useNav } from './nav.js'
import { useDevMode } from '@/hooks/useDevMode.js'

import styles from './TitleBar.module.css'

/** Icon buttons over the top right corner of every page */
const TitleBar: React.FC = () => {
  const { sheet } = useNav()
  const [devMode] = useDevMode()

  return (
    <div className={styles.titlebar}>
      <div className={styles.actions} data-titlebar-actions>
        {devMode ? (
          <Button
            variant="icon"
            icon="code"
            aria-label="Developer menu"
            aria-pressed={sheet === 'developer'}
            onClick={() => openSheet(sheet === 'developer' ? null : 'developer')}
          />
        ) : null}
        <Button
          variant="icon"
          icon="settings"
          aria-label="Settings"
          aria-pressed={sheet === 'settings'}
          onClick={() => openSheet(sheet === 'settings' ? null : 'settings')}
        />
        <Button variant="icon" icon="close" aria-label="Close window" onClick={() => window.close()} />
      </div>
    </div>
  )
}

export default TitleBar
