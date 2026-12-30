import React, { createContext, useEffect, useRef, useState } from 'react'

import Screensaver from '@/components/Screensaver/Screensaver.tsx'

import { send, useLink, useMessage } from '@/lib/link.ts'

export type SleepState = 'off' | 'screensaver' | 'sleep'

interface SleepContextProps {
  sleepState: SleepState
  setSleepState: (state: SleepState) => void
}

const SleepContext = createContext<SleepContextProps>({
  sleepState: 'off',
  setSleepState: () => null
})

/** Any of these, while asleep, wakes the screen and goes no further */
const INPUT_EVENTS = ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'wheel']
/** The press that woke the screen is followed by these; they must not reach the screens */
const FOLLOW_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'keyup']
const WAKE_EVENTS = ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'wheel']
const FOLLOW_MS = 600
/** After the link has been down this long, the screen goes to the screensaver */
const LINK_DOWN_MS = 10 * 1000

const SleepContextProvider = ({ children }: { children: React.ReactNode }) => {
  const { ready, everReady } = useLink()
  const [sleepState, setSleepState] = useState<SleepState>('off')
  const sleepRef = useRef<SleepState>('off')
  sleepRef.current = sleepState
  const followUntil = useRef(0)

  // one capture listener on the window runs before anything underneath it
  useEffect(() => {
    function wake() {
      sleepRef.current = 'off'
      followUntil.current = Date.now() + FOLLOW_MS
      setSleepState('off')
      send('wake')
    }

    function guard(e: Event) {
      const asleep = sleepRef.current !== 'off'
      if (asleep && WAKE_EVENTS.includes(e.type)) wake()
      const swallow = asleep || (Date.now() < followUntil.current && FOLLOW_EVENTS.includes(e.type))
      if (!swallow) return
      e.stopImmediatePropagation()
      e.preventDefault()
    }

    for (const type of INPUT_EVENTS) window.addEventListener(type, guard, { capture: true, passive: false })
    return () => {
      for (const type of INPUT_EVENTS) window.removeEventListener(type, guard, { capture: true })
    }
  }, [])

  // on every (re)connect the PC is awake
  useEffect(() => {
    if (!ready) return
    sleepRef.current = 'off'
    setSleepState('off')
    send('wake')
  }, [ready])

  // the link has been down too long after being up: show the screensaver
  useEffect(() => {
    if (ready || !everReady) return
    const t = setTimeout(() => setSleepState(s => (s === 'off' ? 'screensaver' : s)), LINK_DOWN_MS)
    return () => clearTimeout(t)
  }, [ready, everReady])

  useMessage('sleep', data => setSleepState(data === 'screensaver' ? 'screensaver' : 'sleep'))
  useMessage('wake', () => setSleepState('off'))

  return (
    <SleepContext.Provider value={{ sleepState, setSleepState }}>
      {children}
      <Screensaver type={sleepState} />
    </SleepContext.Provider>
  )
}

export { SleepContext, SleepContextProvider }
