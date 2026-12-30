import { app } from 'electron'
import { migrateFromGlanceThing } from './features/migrate.js'
import * as store from './core/store.js'
import { log, LogLevel, setLogLevel } from './core/log.js'
import { registerProtocols, registerSchemes } from './protocols.js'
import { registerIpc } from './ipc.js'
import { createTray } from './tray.js'
import { markQuitting, sendToWindow, showWindow } from './window.js'
import { startMonitor } from './device/monitor.js'
import { server } from './server/server.js'
import { gameWatcher } from './features/game.js'
import { updater } from './features/updater.js'
import { isWindows } from './core/platform.js'

const APP_ID = 'com.vibething.app'

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  // Migration runs before settings are read: it copies the GlanceThing settings folder.
  migrateFromGlanceThing()
  store.load()
  setLogLevel(store.get<number>('logLevel') ?? LogLevel.INFO)
  store.onChange('logLevel', value => setLogLevel(typeof value === 'number' ? value : LogLevel.INFO))
  log('Welcome!', 'VibeThing')

  app.setAppUserModelId(APP_ID)

  registerSchemes()

  app.whenReady().then(() => {
    registerProtocols()
    registerIpc()

    createTray(() => {
      markQuitting()
      app.quit()
    })
    if (store.get<boolean>('launchMinimized') !== true) showWindow()

    server.onStatus(info => sendToWindow('serverStatus', info))
    if (store.get<boolean>('setupComplete') === true) {
      void server.start().catch(e => log(`Server did not start: ${e instanceof Error ? e.message : String(e)}`, 'server', LogLevel.ERROR))
    }

    gameWatcher.start()
    updater.on('change', state => sendToWindow('updateState', state))
    updater.start()

    startMonitor(state => sendToWindow('carThingState', state))

    if (isWindows) {
      app.setLoginItemSettings({ openAtLogin: store.get<boolean>('launchOnStartup') === true })
    }
    store.onChange('launchOnStartup', value => {
      if (isWindows) app.setLoginItemSettings({ openAtLogin: value === true })
    })
  })

  app.on('before-quit', () => markQuitting())
  // closing the window leaves the app running in the tray
  app.on('window-all-closed', () => {})
}
