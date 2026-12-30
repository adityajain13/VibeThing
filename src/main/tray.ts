import { app, Menu, nativeTheme, Tray } from 'electron'
import { resourceFile } from './core/paths.js'
import { showWindow } from './window.js'

let tray: Tray | null = null

function iconPath(): string {
  if (process.platform === 'win32') {
    return resourceFile('stable', nativeTheme.shouldUseDarkColors ? 'tray-dark.ico' : 'tray-light.ico')
  }
  return resourceFile('stable', 'tray.png')
}

export function createTray(onQuit: () => void): void {
  if (tray) return
  tray = new Tray(iconPath())
  tray.setToolTip(`VibeThing ${app.getVersion()}`)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `VibeThing ${app.getVersion()}`, enabled: false },
      { type: 'separator' },
      { label: 'Show', click: () => showWindow() },
      { label: 'Quit', click: () => onQuit() }
    ])
  )
  tray.on('click', () => showWindow())
  nativeTheme.on('updated', () => tray?.setImage(iconPath()))
}
