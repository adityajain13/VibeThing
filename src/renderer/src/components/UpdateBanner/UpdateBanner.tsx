import React, { useState } from 'react'

import { useUpdateState } from '@/hooks/useUpdateState.js'

import styles from './UpdateBanner.module.css'

/** A slim strip above the page when a new version is ready or available */
const UpdateBanner: React.FC = () => {
  const state = useUpdateState()
  // dismissed for this version only; a fresh launch shows it again
  const [dismissed, setDismissed] = useState<string | null>(null)

  if (!state) return null
  const { status, version, needsPermission } = state
  if (status !== 'ready' && status !== 'available') return null
  if (!version || dismissed === version) return null

  const ready = status === 'ready'

  return (
    <div className={styles.banner}>
      <span className="material-icons">
        {ready ? 'system_update_alt' : 'new_releases'}
      </span>
      <p className={styles.text}>
        {ready
          ? needsPermission
            ? `VibeThing ${version} is ready to install. Windows will ask for permission.`
            : `VibeThing ${version} is ready to install.`
          : `VibeThing ${version} is available.`}
      </p>
      <button
        className={styles.action}
        onClick={() => (ready ? window.api.installUpdate() : window.api.openUpdatePage())}
      >
        {ready ? 'Restart now' : 'Get it'}
      </button>
      <button
        className={styles.close}
        aria-label="Dismiss"
        onClick={() => setDismissed(version)}
      >
        <span className="material-icons">close</span>
      </button>
    </div>
  )
}

export default UpdateBanner
