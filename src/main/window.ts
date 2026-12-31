import { app, BrowserWindow, Notification, screen, shell } from 'electron'
import { join } from 'path'
import * as store from './core/store.js'
import { resourceFile } from './core/paths.js'
import { MIN_SIZE, restoreBounds } from './windowBounds.js'

let win: BrowserWindow | null = null
let quitting = false

export function markQuitting(): void {
  quitting = true
}

function isWeb(url: string): boolean {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    ...restoreBounds(
      store.get('windowBounds'),
      screen.getAllDisplays().map(d => d.workArea)
    ),
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    show: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    backgroundColor: '#0f1110',
    icon: resourceFile('stable', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  if (store.get<boolean>('windowMaximized') === true) created.maximize()

  created.on('ready-to-show', () => created.show())

  // the window goes away completely, which frees its memory; the app stays in the tray
  created.on('close', () => {
    // the size to go back to when it's maximized
    store.set('windowBounds', created.getNormalBounds())
    store.set('windowMaximized', created.isMaximized())
    if (quitting) return
    if (store.get<boolean>('firstClose') !== false) {
      store.set('firstClose', false)
      new Notification({
        title: 'VibeThing is still running',
        body: 'You can find it next to the clock.'
      }).show()
    }
  })

  created.on('closed', () => {
    if (win === created) win = null
  })

  // Links leave for the browser; only web addresses are allowed.
  created.webContents.setWindowOpenHandler(({ url }) => {
    if (isWeb(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // F12 opens the developer tools in development builds only.
  created.webContents.on('before-input-event', (event, input) => {
    if (app.isPackaged || input.type !== 'keyDown' || input.key !== 'F12') return
    created.webContents.toggleDevTools()
    event.preventDefault()
  })

  created.webContents.on('will-navigate', (event, url) => {
    const appUrl = created.webContents.getURL()
    if (url === appUrl) return
    event.preventDefault()
    if (isWeb(url)) void shell.openExternal(url)
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void created.loadURL(devUrl)
  } else {
    void created.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return created
}

export function showWindow(): void {
  if (!win || win.isDestroyed()) {
    win = createWindow()
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

export function sendToWindow(event: string, ...args: unknown[]): void {
  if (!win || win.isDestroyed()) return
  win.webContents.send(event, ...args)
}

export function isWindowOpen(): boolean {
  return !!win && !win.isDestroyed() && win.isVisible()
}
