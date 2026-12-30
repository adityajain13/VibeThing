import { app } from 'electron'

// https://github.com/electron/electron/issues/46538
if (process.platform === 'linux')
  app.commandLine.appendSwitch('gtk-version', '3')

import {
  shell,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  Notification,
  protocol,
  net,
  nativeImage,
  nativeTheme
} from 'electron'

import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import path, { join } from 'path'
import fs from 'fs'
import { pathToFileURL } from 'url'

import {
  getPlaybackHandlerConfig,
  getStorageValue,
  loadStorage,
  setPlaybackHandlerConfig,
  setStorageValue,
  getSocketPassword
} from './lib/storage.js'
import {
  clearLogs,
  downloadLogs,
  findOpenPort,
  getLogs,
  isDev,
  isNightly,
  isPortOpen,
  log,
  LogLevel,
  resourceFolder,
  setLogLevel
} from './lib/utils.js'
import {
  findCarThing,
  rebootCarThing,
  installApp,
  checkInstalledApp,
  getCarThingHealth,
  forwardSocketServer,
  getAdbExecutable,
  getBrightness,
  setBrightnessSmooth,
  getAutoBrightness,
  setAutoBrightness,
  restore,
  restartChromium
} from './lib/adb.js'
import {
  getShortcuts,
  addShortcut,
  removeShortcut,
  updateShortcut,
  uploadShortcutImage,
  getShortcutImagePath,
  removeShortcutImage,
  updateApps
} from './lib/shortcuts.js'

import {
  hasCustomWebApp,
  importCustomWebApp,
  removeCustomWebApp
} from './lib/webapp.js'
import {
  uploadScreensaverImage,
  removeScreensaverImage,
  hasCustomScreensaverImage
} from './lib/screensaver.js'

import { playbackManager } from './lib/playback/playback.js'
import { gameWatcher } from './lib/game.js'
import { updater, RELEASES_PAGE } from './lib/updater.js'
import { applyPatch, getPatches } from './lib/patches.js'
import { serverManager } from './lib/server.js'
import { migrateFromGlanceThing } from './lib/migrate.js'
import { getLocalClientDir } from './lib/webapp.js'
import { exportSettings, importSettings } from './lib/backup.js'
import { getVlcSettings, testVlc } from './lib/playback/vlc.js'
import { sendTestNotification, testNotificationAccess } from './lib/widgets/notifications.js'
import { geocode } from './lib/widgets/weather.js'
import { listMixerTargets } from './lib/widgets/mixer.js'
import { runMacroDefinition } from './lib/macros.js'
import { parseKeys } from './lib/windowsHelper.js'
import { getClientConfig, getMacros } from './lib/config.js'
import { Macro } from './types/Config.js'

let quitting = false
app.on('before-quit', () => (quitting = true))

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux'
      ? { icon: `${resourceFolder}/icon.png` }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js')
    },
    titleBarStyle: 'hidden',
    resizable: false,
    maximizable: false,
    minimizable: false
  })

  mainWindow.on('ready-to-show', async () => {
    mainWindow!.show()
    mainWindow!.center()
    mainWindow?.setWindowButtonVisibility?.(false)
    app.dock?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
    // the tray hint only makes sense if the app keeps running
    if (quitting) return
    const firstClose = getStorageValue('firstClose')

    if (firstClose !== false) {
      setStorageValue('firstClose', false)

      new Notification({
        title: 'Still Running!',
        body: 'VibeThing has been minimized to the system tray, and is still running in the background!'
      }).show()
    }
    app.dock?.hide()
  })

  mainWindow.webContents.setWindowOpenHandler(details => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    mainWindow.focus()
  } else {
    createWindow()
  }
})

// serves the CarThing client to the desktop app's live preview
protocol.registerSchemesAsPrivileged([
  { scheme: 'gtpreview', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

app.on('ready', async () => {
  log('Welcome!', 'VibeThing')

  const gotLock = app.requestSingleInstanceLock()
  if (!gotLock) return app.quit()

  migrateFromGlanceThing()
  loadStorage()
  setLogLevel(getStorageValue('logLevel') ?? LogLevel.INFO)

  if (
    process.env.NODE_ENV === 'development' &&
    getStorageValue('devMode') === null
  ) {
    setStorageValue('devMode', true)
  }
  if (isDev()) log('Running in development mode', 'VibeThing')
  electronApp.setAppUserModelId(isNightly ? 'com.vibething.app.nightly' : 'com.vibething.app')

  const adbPath = await getAdbExecutable().catch(err => ({ err }))

  if (typeof adbPath === 'object' && adbPath.err) {
    log(
      `Failed to get ADB executable: ${adbPath.err.message}`,
      'adb',
      LogLevel.ERROR
    )
  } else {
    if (adbPath === 'adb') log('Using system adb', 'adb')
    else log(`Using downloaded ADB from path: ${adbPath}`, 'adb')
  }

  // never let a server problem stop the window and CarThing checks
  if (getStorageValue('setupComplete') === true)
    await serverManager.start().catch(err =>
      log(`Server failed to start: ${err}`, 'VibeThing', LogLevel.ERROR)
    )
  gameWatcher.start()

  updater.on('change', state => mainWindow?.webContents.send('updateState', state))
  updater.start()

  await setupIpcHandlers()
  await setupTray()

  serverManager.on('status', up => {
    mainWindow?.webContents.send('serverStatus', up)
  })

  protocol.handle('shortcut', req => {
    const name = req.url.split('/').pop()
    if (!name) return new Response(null, { status: 404 })
    const path = getShortcutImagePath(name.split('?')[0])
    if (!path) return new Response(null, { status: 404 })
    return net.fetch(`file://${path}`)
  })

  protocol.handle('gtpreview', req => {
    const dir = getLocalClientDir()
    if (!dir) return new Response('no local client build', { status: 404 })
    // the client is built for /usr/share/qt-superbird-app/webapp/ on the device
    let rel = decodeURIComponent(new URL(req.url).pathname)
      .replace(/^\/usr\/share\/qt-superbird-app\/webapp/, '')
      .replace(/^\/+/, '')
    if (!rel) rel = 'index.html'
    const file = path.resolve(dir, rel)
    if (!file.startsWith(path.resolve(dir)) || !fs.existsSync(file))
      return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })

  if (getStorageValue('launchMinimized') !== true) createWindow()
  else app.dock?.hide()
})

app.on('browser-window-created', (_, window) => {
  optimizer.watchWindowShortcuts(window)
})

app.on('window-all-closed', () => {
  // don't quit the process
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

enum IPCHandler {
  FindCarThing = 'findCarThing',
  FindSetupCarThing = 'findSetupCarThing',
  RebootCarThing = 'rebootCarThing',
  RestoreCarThing = 'restoreCarThing',
  InstallApp = 'installApp',
  StartServer = 'startServer',
  StopServer = 'stopServer',
  GetServerInfo = 'getServerInfo',
  ForwardSocketServer = 'forwardSocketServer',
  GetVersion = 'getVersion',
  GetStorageValue = 'getStorageValue',
  SetStorageValue = 'setStorageValue',
  TriggerCarThingStateUpdate = 'triggerCarThingStateUpdate',
  UploadShortcutImage = 'uploadShortcutImage',
  RemoveNewShortcutImage = 'removeNewShortcutImage',
  GetShortcuts = 'getShortcuts',
  AddShortcut = 'addShortcut',
  RemoveShortcut = 'removeShortcut',
  UpdateShortcut = 'updateShortcut',
  IsDevMode = 'isDevMode',
  GetBrightness = 'getBrightness',
  SetBrightness = 'setBrightness',
  GetPatches = 'getPatches',
  ApplyPatch = 'applyPatch',
  ValidateConfig = 'validateConfig',
  GetPlaybackHandlerConfig = 'getPlaybackHandlerConfig',
  SetPlaybackHandlerConfig = 'setPlaybackHandlerConfig',
  RestartPlaybackHandler = 'restartPlaybackHandler',
  HasCustomClient = 'hasCustomClient',
  ImportCustomClient = 'importCustomClient',
  RemoveCustomClient = 'removeCustomClient',
  GetLogs = 'getLogs',
  ClearLogs = 'clearLogs',
  DownloadLogs = 'downloadLogs',
  UploadScreensaverImage = 'uploadScreensaverImage',
  RemoveScreensaverImage = 'removeScreensaverImage',
  HasCustomScreensaverImage = 'hasCustomScreensaverImage',
  OpenDevTools = 'openDevTools',
  GetChannel = 'getChannel',
  GetUpdateState = 'getUpdateState',
  CheckUpdate = 'checkUpdate',
  InstallUpdate = 'installUpdate',
  OpenUpdatePage = 'openUpdatePage',
  FindOpenPort = 'findOpenPort',
  IsPortOpen = 'isPortOpen',
  GeocodeLocation = 'geocodeLocation',
  TestMacro = 'testMacro',
  GetMixerTargets = 'getMixerTargets',
  ValidateKeys = 'validateKeys',
  GetClientConfig = 'getClientConfig',
  GetMacros = 'getMacros',
  HasPreviewClient = 'hasPreviewClient',
  ExportSettings = 'exportSettings',
  ImportSettings = 'importSettings',
  GetPreviewConnection = 'getPreviewConnection',
  GetVlcSettings = 'getVlcSettings',
  SaveVlcSettings = 'saveVlcSettings',
  TestVlc = 'testVlc',
  TestNotifications = 'testNotifications',
  SendTestNotification = 'sendTestNotification',
  QuitApp = 'quitApp'
}

async function setupIpcHandlers() {
  ipcMain.handle(IPCHandler.FindCarThing, async () => {
    const found = await findCarThing().catch(err => ({ err }))
    if (typeof found !== 'string' && found?.err) return found.err.message
    return !!found
  })

  ipcMain.handle(IPCHandler.FindSetupCarThing, async () => {
    const found = await findCarThing()
    if (!found) return 'not_found'

    const installed = await checkInstalledApp(found)
    if (!installed) return 'not_installed'

    return 'ready'
  })

  ipcMain.handle(IPCHandler.RebootCarThing, async () => {
    await rebootCarThing(null)
  })

  ipcMain.handle(IPCHandler.RestoreCarThing, async () => {
    await restore(null)
  })

  ipcMain.handle(IPCHandler.InstallApp, async () => {
    const res = await installApp(null).catch(err => ({ err }))
    if (res && typeof res === 'object' && 'err' in res)
      return res.err.message
    return true
  })

  ipcMain.handle(IPCHandler.StartServer, async () => {
    await serverManager.start()
  })

  ipcMain.handle(IPCHandler.StopServer, async () => {
    await serverManager.stop()
  })

  ipcMain.handle(IPCHandler.GetServerInfo, async () => {
    return serverManager.getServerInfo()
  })

  ipcMain.handle(IPCHandler.ForwardSocketServer, async () => {
    await forwardSocketServer(null)
  })

  ipcMain.handle(IPCHandler.GetVersion, () => {
    return app.getVersion()
  })

  ipcMain.handle(IPCHandler.GetStorageValue, (_event, key) => {
    return getStorageValue(key)
  })

  ipcMain.handle(IPCHandler.SetStorageValue, (_event, key, value) => {
    return setStorageValue(key, value)
  })

  // every 10 minutes, note the CarThing's free memory so a restart can be explained
  let lastHealthLog = 0
  async function logHealth(device: string, why: string) {
    lastHealthLog = Date.now()
    const h = await getCarThingHealth(device)
    const up = h.uptimeSec === null ? 'unknown' : `${Math.floor(h.uptimeSec / 60)} min`
    log(
      `${why}: CarThing up ${up}, ${h.memAvailableMb ?? '?'} MB of ${h.memTotalMb ?? '?'} MB memory free`,
      'CarThingState'
    )
    return h
  }

  let lastMemCheck = 0
  // 0 = fine, 1 = asked the client to reload, 2 = restarted the browser
  let lowMemoryStage = 0
  let lastBrowserRestart = 0
  // the CarThing restarts itself when it runs out of memory; free some up first
  const LOW_MEMORY_MB = 40
  async function checkMemory(device: string) {
    lastMemCheck = Date.now()
    const h = await getCarThingHealth(device)
    if (h.memAvailableMb === null) return
    if (h.memAvailableMb >= LOW_MEMORY_MB + 20) {
      lowMemoryStage = 0
      return
    }
    if (h.memAvailableMb >= LOW_MEMORY_MB) return
    if (lowMemoryStage === 0) {
      lowMemoryStage = 1
      log(`CarThing is low on memory (${h.memAvailableMb} MB free); reloading the screen`, 'CarThingState', LogLevel.WARN)
      serverManager.broadcast('reload', null)
    } else {
      // at most one browser restart every 30 minutes
      if (lowMemoryStage === 2 && Date.now() - lastBrowserRestart < 30 * 60 * 1000) return
      lowMemoryStage = 2
      lastBrowserRestart = Date.now()
      log(`CarThing is still low on memory (${h.memAvailableMb} MB free); restarting its browser`, 'CarThingState', LogLevel.WARN)
      await restartChromium(device)
    }
  }

  async function carThingStateUpdate() {
    const found = await findCarThing().catch(err => {
      log(
        `Got an error while finding CarThing: ${err.message}`,
        'CarThingState',
        LogLevel.ERROR
      )
      return null
    })

    if (found) {
      const installed = await checkInstalledApp(found)

      // installed, but by another version of the app (or before the
      // connection password changed): reinstall so they match
      if (installed && getStorageValue('installedClientVersion') !== app.getVersion()) {
        log(
          `CarThing has an older client (${getStorageValue('installedClientVersion') ?? 'unknown'}); updating`,
          'CarThingState'
        )
        mainWindow?.webContents.send('carThingState', 'installing')
        await installApp(found)
      }

      if (installed) {
        mainWindow?.webContents.send('carThingState', 'ready')
        await forwardSocketServer(found)

        const autoBrightness = getStorageValue('autoBrightness') ?? true
        if ((await getAutoBrightness(found)) !== autoBrightness)
          setAutoBrightness(found, autoBrightness)

        if (!autoBrightness) {
          const brightness = getStorageValue('brightness') ?? 0.5
          if ((await getBrightness(found)) !== brightness)
            setBrightnessSmooth(found, brightness)
        }
        if (Date.now() - lastHealthLog > 10 * 60 * 1000) await logHealth(found, 'Health')
        if (Date.now() - lastMemCheck > 2 * 60 * 1000) await checkMemory(found)
      } else {
        // the client lives in the CarThing's /tmp, so it's only missing after the CarThing restarts
        await logHealth(found, 'Client missing, the CarThing has restarted')
        lowMemoryStage = 0
        const willAutoInstall = getStorageValue('installAutomatically')
        if (willAutoInstall) {
          mainWindow?.webContents.send('carThingState', 'installing')
          await installApp(found)
        } else {
          mainWindow?.webContents.send('carThingState', 'not_installed')
        }
      }
    } else {
      mainWindow?.webContents.send('carThingState', 'not_found')
    }
  }

  async function interval() {
    await carThingStateUpdate().catch(err => {
      log(
        `Error updating state: ${err.message}`,
        'CarThingState',
        LogLevel.ERROR
      )
    })

    setTimeout(interval, 5000)
  }

  interval()

  ipcMain.handle(IPCHandler.TriggerCarThingStateUpdate, async () => {
    await carThingStateUpdate()
  })

  ipcMain.handle(IPCHandler.UploadShortcutImage, async (_event, name) => {
    return await uploadShortcutImage(name)
  })

  ipcMain.handle(IPCHandler.RemoveNewShortcutImage, async () => {
    return removeShortcutImage('new')
  })

  ipcMain.handle(IPCHandler.GetShortcuts, async () => {
    return getShortcuts()
  })

  ipcMain.handle(IPCHandler.AddShortcut, async (_event, shortcut) => {
    addShortcut(shortcut)
    await updateApps()
  })

  ipcMain.handle(IPCHandler.RemoveShortcut, async (_event, shortcut) => {
    removeShortcut(shortcut)
    await updateApps()
  })

  ipcMain.handle(IPCHandler.UpdateShortcut, async (_event, shortcut) => {
    updateShortcut(shortcut)
    await updateApps()
  })

  ipcMain.handle(IPCHandler.IsDevMode, async () => {
    return isDev()
  })

  ipcMain.handle(IPCHandler.GetBrightness, async () => {
    return await getBrightness(null)
  })

  ipcMain.handle(IPCHandler.SetBrightness, async (_event, value) => {
    return await setBrightnessSmooth(null, value)
  })

  ipcMain.handle(IPCHandler.GetPatches, async () => {
    return await getPatches()
  })

  ipcMain.handle(IPCHandler.ApplyPatch, async (_event, patch) => {
    return await applyPatch(patch)
  })

  ipcMain.handle(
    IPCHandler.ValidateConfig,
    async (_event, handlerName, config) => {
      const valid = playbackManager.validateConfig(handlerName, config)
      return valid
    }
  )

  ipcMain.handle(
    IPCHandler.GetPlaybackHandlerConfig,
    (_event, handlerName) => {
      return getPlaybackHandlerConfig(handlerName)
    }
  )

  ipcMain.handle(
    IPCHandler.SetPlaybackHandlerConfig,
    (_event, handlerName, config) => {
      return setPlaybackHandlerConfig(handlerName, config)
    }
  )

  ipcMain.handle(IPCHandler.RestartPlaybackHandler, async () => {
    const playbackHandler = getStorageValue('playbackHandler')
    if (!playbackHandler) return

    playbackManager.setup(playbackHandler)
  })

  ipcMain.handle(IPCHandler.HasCustomClient, async () => {
    return hasCustomWebApp()
  })

  ipcMain.handle(IPCHandler.ImportCustomClient, async () => {
    const res = await importCustomWebApp().catch(err => err.message)
    if (typeof res === 'string') return res
    await installApp(null)
    return true
  })

  ipcMain.handle(IPCHandler.RemoveCustomClient, async () => {
    await removeCustomWebApp()
    await installApp(null)
    return true
  })

  ipcMain.handle(IPCHandler.GetLogs, async () => {
    return getLogs()
  })

  ipcMain.handle(IPCHandler.ClearLogs, async () => {
    return clearLogs()
  })

  ipcMain.handle(IPCHandler.DownloadLogs, async () => {
    await downloadLogs()
  })

  ipcMain.handle(IPCHandler.UploadScreensaverImage, async () => {
    return await uploadScreensaverImage()
  })

  ipcMain.handle(IPCHandler.RemoveScreensaverImage, async () => {
    return removeScreensaverImage()
  })

  ipcMain.handle(IPCHandler.HasCustomScreensaverImage, async () => {
    return hasCustomScreensaverImage()
  })

  ipcMain.handle(IPCHandler.OpenDevTools, () => {
    if (mainWindow) {
      mainWindow.webContents.openDevTools()
    }
  })

  ipcMain.handle(IPCHandler.GetChannel, () => {
    return isNightly ? 'nightly' : 'stable'
  })

  ipcMain.handle(IPCHandler.GetUpdateState, () => updater.state)

  ipcMain.handle(IPCHandler.CheckUpdate, () => updater.check(true))

  ipcMain.handle(IPCHandler.InstallUpdate, () => updater.install())

  // the URL comes from the updater, never from the renderer
  ipcMain.handle(IPCHandler.OpenUpdatePage, async () => {
    await shell.openExternal(updater.state.url ?? RELEASES_PAGE)
  })

  ipcMain.handle(IPCHandler.FindOpenPort, async () => {
    return await findOpenPort()
  })

  ipcMain.handle(IPCHandler.IsPortOpen, async (_event, port) => {
    return await isPortOpen(port as number)
  })

  ipcMain.handle(IPCHandler.GeocodeLocation, async (_event, query) => {
    return await geocode(String(query)).catch(() => [])
  })

  ipcMain.handle(IPCHandler.TestMacro, async (_event, macro) => {
    return await runMacroDefinition(macro as Macro)
  })

  ipcMain.handle(IPCHandler.GetMixerTargets, async () => {
    return await listMixerTargets()
  })

  ipcMain.handle(IPCHandler.ValidateKeys, (_event, keys) => {
    return parseKeys(String(keys)) !== null
  })

  ipcMain.handle(IPCHandler.GetClientConfig, () => getClientConfig())

  ipcMain.handle(IPCHandler.GetMacros, () => getMacros())

  ipcMain.handle(IPCHandler.HasPreviewClient, () => getLocalClientDir() !== null)

  ipcMain.handle(IPCHandler.ExportSettings, () => exportSettings())

  ipcMain.handle(IPCHandler.ImportSettings, () => importSettings())

  ipcMain.handle(IPCHandler.GetVlcSettings, () => ({
    ...getVlcSettings(),
    hasPassword: !!getStorageValue('vlcPassword')
  }))

  ipcMain.handle(IPCHandler.SaveVlcSettings, (_e, s: { enabled: boolean; port: number; password?: string }) => {
    setStorageValue('vlc', { enabled: !!s.enabled, port: Number(s.port) || 8080 })
    if (typeof s.password === 'string') setStorageValue('vlcPassword', s.password, true)
    return true
  })

  ipcMain.handle(IPCHandler.TestVlc, (_e, s: { port: number; password?: string }) =>
    testVlc(Number(s.port) || 8080, typeof s.password === 'string' ? s.password : ((getStorageValue('vlcPassword', true) as string) ?? ''))
  )

  ipcMain.handle(IPCHandler.TestNotifications, () => testNotificationAccess())
  ipcMain.handle(IPCHandler.SendTestNotification, () => sendTestNotification())

  ipcMain.handle(IPCHandler.QuitApp, () => app.quit())

  // lets the Customize preview read live data from our own server (read-only)
  ipcMain.handle(IPCHandler.GetPreviewConnection, () => {
    const info = serverManager.getServerInfo()
    if (!info.running || !info.port) return null
    return { port: info.port, password: getSocketPassword() }
  })
}

async function setupTray() {
  // white on a dark taskbar, dark on a light one
  const trayIcon = () =>
    process.platform === 'win32'
      ? `${resourceFolder}/tray-${nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? 'dark' : 'light'}.ico`
      : nativeImage.createFromPath(`${resourceFolder}/tray.png`).resize({ height: 24, width: 24 })
  const tray = new Tray(trayIcon())
  nativeTheme.on('updated', () => tray.setImage(trayIcon()))

  const contextMenu = Menu.buildFromTemplate([
    {
      label: `VibeThing${isNightly ? ' Nightly' : ''} v${app.getVersion()}`,
      enabled: false
    },
    {
      type: 'separator'
    },
    {
      label: 'Show',
      click: () => {
        if (mainWindow) {
          mainWindow.show()
        } else {
          createWindow()
        }
      }
    },
    {
      label: 'Quit',
      click: () => {
        app.quit()
      }
    }
  ])

  tray.setContextMenu(contextMenu)

  tray.setToolTip(
    `VibeThing${isNightly ? ' Nightly' : ''} v${app.getVersion()}`
  )

  tray.on('click', () => {
    if (process.platform === 'darwin') return
    if (mainWindow) {
      mainWindow.show()
    } else {
      createWindow()
    }
  })
}
