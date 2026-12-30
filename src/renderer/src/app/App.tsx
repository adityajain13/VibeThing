import React, { useEffect, useState } from 'react'

import { closeSheet, goSetup, useNav } from './nav.js'
import TitleBar from './TitleBar.js'
import { useDevMode } from '@/hooks/useDevMode.js'

import Home from '@/pages/Home/Home.js'
import Setup from '@/pages/Setup/Setup.js'
import Settings from '@/pages/Settings/Settings.js'
import Shortcuts from '@/pages/Shortcuts/Shortcuts.js'
import Developer from '@/pages/Developer/Developer.js'
import Customize from '@/pages/Customize/Customize.js'

/** Routes between the two pages and mounts the sheets over them */
const App: React.FC = () => {
  const { page, sheet } = useNav()
  const [devMode] = useDevMode()
  const [checked, setChecked] = useState(false)

  // first run: nothing shows until we know whether setup is done
  useEffect(() => {
    window.api.getStorageValue('setupComplete').then(done => {
      if (done !== true) goSetup()
      setChecked(true)
    })
  }, [])

  // the developer menu only exists in developer mode
  useEffect(() => {
    if (!devMode && sheet === 'developer') closeSheet()
  }, [devMode, sheet])

  if (!checked) return null

  return (
    <>
      <TitleBar />
      {page.name === 'setup' ? <Setup key={page.key} start={page.start} /> : <Home />}
      <Customize />
      <Settings open={sheet === 'settings'} />
      <Shortcuts open={sheet === 'shortcuts'} />
      <Developer open={sheet === 'developer'} />
    </>
  )
}

export default App
