import React, { useState } from 'react'

import { goHome, type SetupStart } from '@/app/nav.js'

import Welcome from './Welcome.js'
import Device from './Device.js'
import Install from './Install.js'
import Music from './Music.js'
import Connect from './Connect.js'
import Done from './Done.js'

import styles from './Setup.module.css'

export type StepId = 'welcome' | 'device' | 'install' | 'music' | 'connect' | 'done'

// the five numbered steps; the welcome screen comes before them
const NUMBERED: { id: StepId; label: string }[] = [
  { id: 'device', label: 'Device' },
  { id: 'install', label: 'Install' },
  { id: 'music', label: 'Music' },
  { id: 'connect', label: 'Connect' },
  { id: 'done', label: 'Done' }
]

interface SetupProps {
  start?: SetupStart
}

/**
 * The first-run guide. Opened with start 'music' it is only the music source
 * step, and it returns home when that step is done.
 */
const Setup: React.FC<SetupProps> = ({ start }) => {
  const musicOnly = start === 'music'
  const [step, setStep] = useState<StepId>(musicOnly ? 'music' : 'welcome')

  const order = NUMBERED.map(s => s.id)
  const index = order.indexOf(step)

  const next = () => {
    if (musicOnly && step === 'music') return goHome()
    setStep(order[index + 1] ?? 'done')
  }

  const back = () => {
    if (musicOnly) return goHome()
    setStep(index <= 0 ? 'welcome' : order[index - 1])
  }

  async function finish() {
    await window.api.setStorageValue('setupComplete', true)
    goHome()
  }

  const showProgress = !musicOnly && step !== 'welcome'

  return (
    <div className={styles.setup}>
      {showProgress ? (
        <ol className={styles.progress} aria-label="Setup progress">
          {NUMBERED.map((s, i) => (
            <li key={s.id} aria-current={s.id === step ? 'step' : undefined} data-done={i < index || undefined}>
              <span className={styles.dot}>{i < index ? <span className="material-icons">check</span> : i + 1}</span>
              <span className={styles.stepLabel}>{s.label}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {step === 'welcome' ? <Welcome onNext={next} /> : null}
      {step === 'device' ? <Device onBack={back} onNext={next} /> : null}
      {step === 'install' ? <Install onBack={back} onNext={next} /> : null}
      {step === 'music' ? <Music musicOnly={musicOnly} onBack={back} onNext={next} /> : null}
      {step === 'connect' ? <Connect onBack={back} onNext={next} /> : null}
      {step === 'done' ? <Done onBack={back} onFinish={finish} /> : null}
    </div>
  )
}

export default Setup
