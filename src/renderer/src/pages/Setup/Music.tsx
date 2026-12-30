import React, { useEffect, useState } from 'react'

import Button from '@/ui/Button.js'
import { useSetting } from '@/hooks/useSetting.js'

import SpotifySetup from './SpotifySetup.js'
import styles from './Setup.module.css'

type Source = 'native' | 'spotify' | 'none'

const OPTIONS: { id: Source; title: string; icon: string; text: string }[] = [
  {
    id: 'native',
    title: 'Windows',
    icon: 'settings_input_component',
    text: 'Anything playing on this PC: Spotify (free or Premium), browsers, most players. No sign-in. VLC needs one setting, in Customize > Widget data.'
  },
  {
    id: 'spotify',
    title: 'Spotify',
    icon: 'rss_feed',
    text: 'Also shows music on your phone and speakers, your queue and likes. Needs Premium and a sign-in.'
  },
  { id: 'none', title: 'None', icon: 'block', text: 'Turns off media feedback on VibeThing.' }
]

interface MusicProps {
  musicOnly: boolean
  onBack: () => void
  onNext: () => void
}

/** Where the music comes from. Saved when you continue */
const Music: React.FC<MusicProps> = ({ musicOnly, onBack, onNext }) => {
  const [saved, , loaded] = useSetting<Source | null>('playbackHandler', null)
  const [choice, setChoice] = useState<Source | null>(null)
  const [spotifySignedIn, setSpotifySignedIn] = useState(false)
  const [saving, setSaving] = useState(false)

  // preselect the current source once it has loaded
  useEffect(() => {
    if (loaded) setChoice(saved)
  }, [loaded])

  const canContinue = choice !== null && (choice !== 'spotify' || spotifySignedIn) && !saving

  async function save() {
    if (!choice) return
    setSaving(true)
    await window.api.setStorageValue('playbackHandler', choice)
    // a finished setup picks up the new source straight away
    if ((await window.api.getStorageValue('setupComplete')) === true) await window.api.restartPlaybackHandler()
    setSaving(false)
    onNext()
  }

  return (
    <section className={styles.step}>
      <h1>{musicOnly ? 'Music source' : 'Choose your music source'}</h1>
      <p>Pick where VibeThing gets what’s playing. You can change this later in Settings.</p>

      <div className={styles.cards} role="radiogroup" aria-label="Music source">
        {OPTIONS.map(option => {
          const selected = choice === option.id
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={styles.card}
              data-selected={selected || undefined}
              onClick={() => setChoice(option.id)}
            >
              <span className="material-icons" aria-hidden="true">
                {option.icon}
              </span>
              <span className={styles.cardTitle}>{option.title}</span>
              <span className={styles.cardText}>{option.text}</span>
            </button>
          )
        })}
      </div>

      {choice === 'spotify' ? <SpotifySetup onSignedIn={setSpotifySignedIn} onUseWindows={() => setChoice('native')} /> : null}

      <footer className={styles.footer}>
        <Button onClick={onBack} icon="arrow_back">
          {musicOnly ? 'Home' : 'Back'}
        </Button>
        <div className={styles.actions}>
          <Button variant="primary" icon="arrow_forward" disabled={!canContinue} onClick={save}>
            Continue
          </Button>
        </div>
      </footer>
    </section>
  )
}

export default Music
