import React, { useState } from 'react'

import Sheet from '@/ui/Sheet.js'
import { closeSheet } from '@/app/nav.js'
import { useDevMode } from '@/hooks/useDevMode.js'

import GeneralSection from './GeneralSection.js'
import StartupSection from './StartupSection.js'
import AdvancedSection from './AdvancedSection.js'
import AboutSection from './AboutSection.js'

import styles from './Settings.module.css'

type Section = 'general' | 'startup' | 'advanced' | 'about'

const TABS: { id: Section; label: string; icon: string; devOnly?: boolean }[] = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'startup', label: 'Startup', icon: 'rocket_launch' },
  { id: 'advanced', label: 'Advanced', icon: 'code', devOnly: true },
  { id: 'about', label: 'About', icon: 'info' }
]

interface SettingsProps {
  open: boolean
}

/** Sections as tabs. Advanced (with the logs) only exists in developer mode */
const Settings: React.FC<SettingsProps> = ({ open }) => {
  const [devMode] = useDevMode()
  const [picked, setPicked] = useState<Section>('general')
  const section = picked === 'advanced' && !devMode ? 'general' : picked

  return (
    <Sheet open={open} title="Settings" width={640} height={600} onClose={closeSheet}>
      <nav className={styles.tabs} aria-label="Settings sections">
        {TABS.filter(tab => !tab.devOnly || devMode).map(tab => (
          <button
            key={tab.id}
            type="button"
            className={styles.tab}
            aria-pressed={section === tab.id}
            onClick={() => setPicked(tab.id)}
          >
            <span className="material-icons" aria-hidden="true">
              {tab.icon}
            </span>
            {tab.label}
          </button>
        ))}
      </nav>
      <div className={styles.content}>
        {section === 'general' ? <GeneralSection /> : null}
        {section === 'startup' ? <StartupSection /> : null}
        {section === 'advanced' ? <AdvancedSection /> : null}
        {section === 'about' ? <AboutSection /> : null}
      </div>
    </Sheet>
  )
}

export default Settings
