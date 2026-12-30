import React, { useEffect, useState } from 'react'

import Button from '@/ui/Button.js'
import Field from '@/ui/Field.js'
import StatusLine from '@/ui/StatusLine.js'

import ui from '@/ui/ui.module.css'
import styles from './Setup.module.css'

interface SpotifySetupProps {
  onSignedIn: (signedIn: boolean) => void
  onUseWindows: () => void
}

type Login = { status: 'idle' } | { status: 'waiting' } | { status: 'error'; message: string }

/** Two steps: make a Spotify app with our redirect address, then sign in with its Client ID */
const SpotifySetup: React.FC<SpotifySetupProps> = ({ onSignedIn, onUseWindows }) => {
  const [loaded, setLoaded] = useState(false)
  const [redirectUri, setRedirectUri] = useState('')
  const [clientId, setClientId] = useState('')
  const [signedIn, setSignedIn] = useState(false)
  const [login, setLogin] = useState<Login>({ status: 'idle' })
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    window.api.spotifyState().then(state => {
      setRedirectUri(state.redirectUri)
      setClientId(state.clientId ?? '')
      setSignedIn(state.signedIn)
      onSignedIn(state.signedIn)
      setLoaded(true)
    })
    // the parent only needs to know about sign-in changes made here
  }, [])

  function update(value: boolean) {
    setSignedIn(value)
    onSignedIn(value)
  }

  async function signIn() {
    setLogin({ status: 'waiting' })
    const result = await window.api.spotifySignIn(clientId.trim())
    if (result.ok) {
      setLogin({ status: 'idle' })
      update(true)
    } else {
      setLogin({ status: 'error', message: result.error })
    }
  }

  async function signOut() {
    await window.api.spotifySignOut()
    update(false)
  }

  async function copy() {
    await navigator.clipboard.writeText(redirectUri)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  if (!loaded) return null

  if (signedIn) {
    return (
      <div className={styles.spotify}>
        <StatusLine tone="ok">Signed in to Spotify.</StatusLine>
        <div>
          <Button onClick={signOut}>Sign out</Button>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.spotify}>
      <div className={styles.noPremium}>
        <p>No Premium? Windows works with free Spotify on this PC, with no sign-in. You only miss the queue, likes and other devices.</p>
        <Button onClick={onUseWindows}>Use Windows</Button>
      </div>
      <div>
        <h2>1. Make a free Spotify app</h2>
        <ol className={styles.steps}>
          <li>
            Open the{' '}
            <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">
              Spotify developer dashboard
            </a>{' '}
            and choose Create app. Give it any name.
          </li>
          <li>
            Paste this redirect address into the app:
            <span className={ui.inputRow}>
              <input type="text" readOnly value={redirectUri} aria-label="Redirect address" />
              <Button onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
            </span>
          </li>
          <li>Tick Web API, then save the app.</li>
        </ol>
      </div>

      <div>
        <h2>2. Sign in</h2>
        <Field label="Client ID" htmlFor="spotify-client-id" stacked>
          <span className={ui.inputRow}>
            <input
              id="spotify-client-id"
              type="text"
              value={clientId}
              onChange={e => setClientId(e.target.value)}
              disabled={login.status === 'waiting'}
            />
            <Button variant="primary" disabled={!clientId.trim() || login.status === 'waiting'} onClick={signIn}>
              Sign in
            </Button>
          </span>
        </Field>
        <div className={styles.statusSlot}>
          {login.status === 'waiting' ? <StatusLine tone="busy">Waiting for Spotify in your browser...</StatusLine> : null}
          {login.status === 'error' ? <StatusLine tone="error">{login.message}</StatusLine> : null}
        </div>
      </div>
    </div>
  )
}

export default SpotifySetup
