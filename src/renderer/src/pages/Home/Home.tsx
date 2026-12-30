import React from 'react'

import icon from '@/assets/icon.png'
import Button from '@/ui/Button.js'
import Spinner from '@/ui/Spinner.js'
import UpdateBanner from '@/components/UpdateBanner/UpdateBanner.js'
import Customize from '@/pages/Customize/Customize.js'
import { goSetup, openSheet } from '@/app/nav.js'
import { useCarThing, type CarThingState } from '@/hooks/useCarThing.js'
import { useSetting } from '@/hooks/useSetting.js'

import styles from './Home.module.css'

const STATUS: Record<Exclude<CarThingState, 'ready'>, string> = {
  not_found: 'Connect your CarThing to this PC with a USB cable.',
  not_installed: 'Your CarThing is connected, but VibeThing isn’t on it yet.',
  installing: 'Putting VibeThing on your CarThing...',
  unknown: 'Looking for your CarThing...'
}

/**
 * Ready with a music source: the banner and the customise screens.
 * Otherwise the status page, with the one next step for the CarThing's state.
 */
const Home: React.FC = () => {
  const carThing = useCarThing()
  const [source, , sourceLoaded] = useSetting<string | null>('playbackHandler', null)

  if (!sourceLoaded) return null

  if (carThing === 'ready' && source !== null) {
    return (
      <div className={styles.page}>
        <UpdateBanner />
        <div className={styles.embedded}>
          <Customize embedded />
        </div>
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <UpdateBanner />
      <main className={styles.home}>
        <img src={icon} alt="" className={styles.icon} />
        <h1>VibeThing</h1>
        <div className={styles.status}>
          {carThing === 'ready' ? (
            <>
              <p>Choose where your music comes from.</p>
              <Button variant="primary" icon="arrow_forward" onClick={() => goSetup('music')}>
                Choose
              </Button>
            </>
          ) : (
            <>
              <p className={styles.line}>
                {carThing === 'installing' || carThing === 'unknown' ? <Spinner /> : null}
                {STATUS[carThing]}
              </p>
              {carThing === 'not_found' || carThing === 'not_installed' ? (
                <Button variant="primary" icon="arrow_forward" onClick={() => goSetup()}>
                  Set up
                </Button>
              ) : null}
            </>
          )}
          <Button onClick={() => openSheet('customize')}>Customize anyway</Button>
        </div>
      </main>
    </div>
  )
}

export default Home
