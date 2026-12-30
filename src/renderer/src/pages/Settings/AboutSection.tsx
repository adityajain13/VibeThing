import React, { useEffect, useRef, useState } from 'react'

import icon from '@/assets/icon.png'
import adij13 from '@/assets/adij13.png'
import { useDevMode } from '@/hooks/useDevMode.js'
import ui from '@/ui/ui.module.css'

import styles from './Settings.module.css'

// five clicks on the version turn developer mode on
const CLICKS_TO_UNLOCK = 5

const AboutSection: React.FC = () => {
  const [devMode, setDevMode] = useDevMode()
  const [version, setVersion] = useState<string | null>(null)
  const clicks = useRef(0)

  useEffect(() => {
    window.api.getVersion().then(setVersion)
  }, [])

  function onVersionClick() {
    if (devMode) return
    clicks.current += 1
    if (clicks.current >= CLICKS_TO_UNLOCK) setDevMode(true)
  }

  return (
    <div className={styles.about}>
      <div className={styles.app}>
        <img src={icon} alt="" />
        <div>
          <h3>VibeThing</h3>
          <button type="button" className={styles.version} onClick={onVersionClick}>
            Version {version ?? '...'}
          </button>
        </div>
      </div>

      <h3 className={styles.creditsTitle}>Credits</h3>
      <ul className={styles.credits}>
        <li className={styles.credit}>
          <img src={adij13} alt="" />
          <div>
            <p className={styles.creditName}>AdiJ13</p>
            <p className={ui.note}>Creator of VibeThing</p>
          </div>
        </li>
        <li className={styles.credit}>
          <span className={styles.initial} aria-hidden="true">
            B
          </span>
          <div>
            <a href="https://bludood.com" target="_blank" rel="noreferrer">
              BluDood
            </a>
            <p className={ui.note}>Made GlanceThing, which VibeThing started from</p>
          </div>
        </li>
        <li className={styles.credit}>
          <span className={styles.initial} aria-hidden="true">
            I
          </span>
          <div>
            <a href="https://github.com/ItsRiprod" target="_blank" rel="noreferrer">
              ItsRiprod
            </a>
            <p className={ui.note}>Made DeskThing, which inspired GlanceThing</p>
          </div>
        </li>
      </ul>
    </div>
  )
}

export default AboutSection
