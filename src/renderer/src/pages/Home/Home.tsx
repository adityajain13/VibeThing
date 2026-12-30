import React, { useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { DevModeContext } from '@/contexts/DevModeContext.js'
import { ModalContext } from '@/contexts/ModalContext.js'

import icon from '@/assets/icon.png'
import iconNightly from '@/assets/icon-nightly.png'

import Customize from '@/pages/Customize/Customize.js'
import UpdateBanner from '@/components/UpdateBanner/UpdateBanner.js'

import styles from './Home.module.css'
import { ChannelContext } from '@/contexts/ChannelContext.js'

enum CarThingState {
  NotFound = 'not_found',
  NotInstalled = 'not_installed',
  Installing = 'installing',
  Ready = 'ready'
}

const Home: React.FC = () => {
  const navigate = useNavigate()
  const { devMode } = useContext(DevModeContext)
  const { setModalOpen } = useContext(ModalContext)
  const { channel } = useContext(ChannelContext)
  const [hasCustomClient, setHasCustomClient] = useState(false)

  // start on the settings page if the CarThing was ready last time, so
  // launching doesn't flash the status page
  const [carThingState, setCarThingState] = useState<CarThingState | null>(
    () => {
      try {
        return localStorage.getItem('lastCarThingState') === CarThingState.Ready
          ? CarThingState.Ready
          : null
      } catch {
        return null
      }
    }
  )
  const carThingStateRef = useRef(carThingState)
  const [needsPlaybackSetup, setNeedsPlaybackSetup] = useState(false)

  useEffect(() => {
    window.api.getStorageValue('setupComplete').then(setupComplete => {
      if (!setupComplete) navigate('/setup')
    })

    const removeListener = window.api.on('carThingState', async s => {
      const state = s as CarThingState

      setCarThingState(state)
      carThingStateRef.current = state
      try {
        localStorage.setItem('lastCarThingState', state)
      } catch {
        /* ignore */
      }
    })

    const stateTimeout = setTimeout(() => {
      if (carThingStateRef.current !== null) return

      window.api.triggerCarThingStateUpdate()
    }, 200)

    window.api.getStorageValue('playbackHandler').then(handler => {
      if (handler === null) setNeedsPlaybackSetup(true)
    })

    return () => {
      removeListener()
      clearTimeout(stateTimeout)
    }
  }, [])

  const updateHasCustomClient = async () =>
    setHasCustomClient(await window.api.hasCustomClient())

  useEffect(() => {
    updateHasCustomClient()
  }, [devMode])

  // the banner stays in the same place in both layouts, so dismissing it
  // holds even when the CarThing state changes
  // ready means there's nothing to report: go straight to the settings
  if (carThingState === CarThingState.Ready && !needsPlaybackSetup)
    return (
      <div className={styles.page}>
        <UpdateBanner />
        <div className={styles.embedded}>
          <Customize embedded />
        </div>
      </div>
    )

  return (
    <div className={styles.page}>
      <UpdateBanner />
      <div className={styles.home}>
        <img src={channel === 'nightly' ? iconNightly : icon} alt="" />
        <h1>VibeThing{channel === 'nightly' ? ' Nightly' : ''}</h1>
        <div className={styles.status}>
          {carThingState === CarThingState.NotFound ? (
            <>
              <p>
                CarThing not found. Please reconnect it to your computer, or
                run setup again.
              </p>
              <button data-type="primary" onClick={() => navigate('/setup')}>
                Setup <span className="material-icons">arrow_forward</span>
              </button>
            </>
          ) : carThingState === CarThingState.NotInstalled ? (
            <>
              <p>CarThing found, but the app is not installed.</p>
              <button data-type="primary" onClick={() => navigate('/setup')}>
                Setup <span className="material-icons">arrow_forward</span>
              </button>
            </>
          ) : carThingState === CarThingState.Installing ? (
            <p>
              CarThing found, but the app is not installed. Installing...
            </p>
          ) : carThingState === CarThingState.Ready ? (
            <>
              <p>CarThing is ready!</p>
              <button data-type="primary" onClick={() => setModalOpen('customize', true)}>
                Customize screens & buttons{' '}
                <span className="material-icons">dashboard_customize</span>
              </button>
            </>
          ) : (
            <p>Checking for CarThing...</p>
          )}
          {carThingState !== CarThingState.Ready && (
            <button onClick={() => setModalOpen('customize', true)}>
              Customize anyway
            </button>
          )}
        </div>
        {needsPlaybackSetup && carThingState === CarThingState.Ready ? (
          <div className={styles.notice}>
            <p>You have not set up a playback handler yet!</p>
            <button onClick={() => navigate('/setup?step=3')}>
              Set up now
            </button>
          </div>
        ) : null}
        {devMode && hasCustomClient ? (
          <div className={styles.notice} data-type="info">
            <p>
              <span className="material-icons">info</span>
              You have a custom client installed!
            </p>
            <button
              className={styles.delete}
              onClick={() =>
                window.api.removeCustomClient().then(updateHasCustomClient)
              }
            >
              Remove
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default Home
