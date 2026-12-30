import { useContext, useEffect, useRef } from 'react'

import { ConfigContext } from '@/contexts/ConfigContext.tsx'
import { UIContext } from '@/contexts/UIContext.tsx'

import AutoSwitch from '@/components/AutoSwitch.tsx'
import FullscreenPlayer from '@/components/FullscreenPlayer/FullscreenPlayer.tsx'
import InputController from '@/components/InputController.tsx'
import Menu from '@/components/Menu/Menu.tsx'
import NightClock from '@/components/NightClock/NightClock.tsx'
import Overlays from '@/components/Overlay/Overlays.tsx'
import Screens from '@/components/Screens/Screens.tsx'
import Statusbar from '@/components/Statusbar/Statusbar.tsx'
import TimerAlerts from '@/components/TimerAlerts.tsx'
import Toast from '@/components/Toast/Toast.tsx'
import VolumeOverlay from '@/components/VolumeOverlay/VolumeOverlay.tsx'

import { useCovered } from '@/lib/overlay.ts'
import { textStyleVars } from '@/lib/textSlots.ts'

import styles from './App.module.css'

const App: React.FC = () => {
  const covered = useCovered()
  const config = useContext(ConfigContext)
  const { screens } = config
  const { screen, fullscreen } = useContext(UIContext)

  // text sizes / weights from the desktop app become CSS variables on :root
  const appliedVars = useRef<string[]>([])
  useEffect(() => {
    const vars = textStyleVars(config.text, config.player.textScale)
    const root = document.documentElement.style
    for (const k of appliedVars.current) if (!(k in vars)) root.removeProperty(k)
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v)
    appliedVars.current = Object.keys(vars)
  }, [config.text, config.player.textScale])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', config.theme ?? 'dark')
  }, [config.theme])

  // the player widget has its own volume readout; elsewhere show a floating one
  const playerVisible = screens[screen]?.columns.some(c => c.includes('player'))

  return (
    <>
      <div className={styles.app} data-blurred={covered}>
        <Statusbar />
        <Screens />
        <FullscreenPlayer />
        {!playerVisible && !fullscreen && <VolumeOverlay fixed />}
      </div>
      <InputController />
      <AutoSwitch />
      <NightClock />
      <TimerAlerts />
      <Toast />
      <Overlays />
      <Menu />
    </>
  )
}

export default App
