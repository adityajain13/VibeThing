import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'fs'
import { calls, type Api } from '../shared/ipc.js'
import * as store from './core/store.js'
import { clearLogs, log, LogLevel, recentLogs } from './core/log.js'
import { freePort, portIsFree } from './core/net.js'
import { carThing } from './device/carthing.js'
import { check as checkDevice } from './device/monitor.js'
import { getPatches, applyPatch } from './device/usbFix.js'
import { hasCustom, importCustom, removeCustom, previewDir } from './device/clientFiles.js'
import { server } from './server/server.js'
import { media } from './media/manager.js'
import * as spotifyAuth from './media/spotifyAuth.js'
import { getVlcSettings, testVlc } from './media/vlc.js'
import * as shortcuts from './features/shortcuts.js'
import * as screensaver from './features/screensaver.js'
import { getClientConfig, getMacros } from './features/config.js'
import { runMacroDefinition } from './features/macros.js'
import { exportSettings, importSettings } from './features/backup.js'
import { updater, RELEASES_PAGE } from './features/updater.js'
import { parseKeys } from './features/windowsHelper.js'
import { geocode } from './features/widgets/weather.js'
import { listMixerTargets } from './features/widgets/mixer.js'
import { sendTestNotification, testNotificationAccess } from './features/widgets/notifications.js'
import { markQuitting } from './window.js'

// Settings that must never reach a window.
const SECRET_KEYS = new Set(['socketPassword', 'vlcPassword', 'spotify'])
const SECRET_PREFIXES = ['playbackConfig.']

function isSecretKey(key: string): boolean {
  return SECRET_KEYS.has(key) || SECRET_PREFIXES.some(p => key.startsWith(p))
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

const handlers: Api = {
  async findCarThing() {
    try {
      return (await carThing.find()) ? true : false
    } catch (e) {
      return errorText(e)
    }
  },

  async findSetupCarThing() {
    const serial = await carThing.find()
    if (!serial) return 'not_found'
    return (await carThing.isInstalled(serial)) ? 'ready' : 'not_installed'
  },

  async rebootCarThing() {
    await carThing.reboot()
  },

  async restoreCarThing() {
    store.set('installAutomatically', false)
    await carThing.restore()
  },

  async installApp() {
    try {
      await carThing.install()
      return true
    } catch (e) {
      return errorText(e)
    }
  },

  async startServer() {
    await server.start()
  },

  async stopServer() {
    await server.stop()
  },

  async getServerInfo() {
    return server.info()
  },

  async forwardSocketServer() {
    await carThing.connectPort()
  },

  async getVersion() {
    return app.getVersion()
  },

  async getStorageValue(key) {
    if (isSecretKey(key)) return null
    return store.get(key)
  },

  async setStorageValue(key, value) {
    if (isSecretKey(key)) return
    store.set(key, value)
  },

  async triggerCarThingStateUpdate() {
    await checkDevice()
  },

  async uploadShortcutImage(name) {
    const picked = await shortcuts.pickImage(name)
    return picked ? (shortcuts.imagePath(name) ?? '') : ''
  },

  async removeNewShortcutImage() {
    shortcuts.dropImage('new')
  },

  async getShortcuts() {
    return shortcuts.list()
  },

  async addShortcut(shortcut) {
    shortcuts.add(shortcut)
  },

  async removeShortcut(id) {
    shortcuts.remove(id)
  },

  async updateShortcut(shortcut) {
    shortcuts.update(shortcut)
  },

  async isDevMode() {
    return store.get<boolean>('devMode') === true
  },

  async getBrightness() {
    return store.get<number>('brightness') ?? 0.5
  },

  // The monitor applies the new level to the device when the setting changes.
  async setBrightness(level) {
    store.set('brightness', level)
  },

  async getPatches() {
    return getPatches()
  },

  async applyPatch(patchName) {
    await applyPatch(patchName)
  },

  async restartPlaybackHandler() {
    await media.refresh()
  },

  async hasCustomClient() {
    return hasCustom()
  },

  async importCustomClient() {
    try {
      const imported = await importCustom()
      if (imported) await carThing.install()
      return imported
    } catch (e) {
      return errorText(e)
    }
  },

  async removeCustomClient() {
    removeCustom()
    await carThing.install()
  },

  async getLogs() {
    return recentLogs()
  },

  async clearLogs() {
    clearLogs()
  },

  async downloadLogs() {
    const picked = await dialog.showSaveDialog({
      defaultPath: 'vibething.txt',
      filters: [{ name: 'Text', extensions: ['txt'] }]
    })
    if (picked.canceled || !picked.filePath) return
    fs.writeFileSync(picked.filePath, recentLogs().join('\n') + '\n')
  },

  async uploadScreensaverImage() {
    return screensaver.pickImage()
  },

  async removeScreensaverImage() {
    screensaver.removeImage()
    return true
  },

  async hasCustomScreensaverImage() {
    return screensaver.hasImage()
  },

  async openDevTools() {
    BrowserWindow.getAllWindows()[0]?.webContents.openDevTools()
  },

  async getUpdateState() {
    return updater.state
  },

  async checkUpdate() {
    return updater.check(true)
  },

  async installUpdate() {
    updater.install()
  },

  async openUpdatePage() {
    await shell.openExternal(updater.state.url ?? RELEASES_PAGE)
  },

  async findOpenPort() {
    return freePort()
  },

  async isPortOpen(port) {
    return portIsFree(port)
  },

  async geocodeLocation(query) {
    return geocode(query).catch(() => [])
  },

  async testMacro(macro) {
    return runMacroDefinition(macro as Parameters<typeof runMacroDefinition>[0])
  },

  async getMixerTargets() {
    return listMixerTargets()
  },

  async validateKeys(keys) {
    return parseKeys(keys) !== null
  },

  async getClientConfig() {
    return getClientConfig()
  },

  async getMacros() {
    return getMacros()
  },

  async hasPreviewClient() {
    return previewDir() !== null
  },

  async exportSettings() {
    return exportSettings()
  },

  async importSettings() {
    return importSettings()
  },

  async getPreviewConnection() {
    const info = server.info()
    if (!info.running || info.port === null) return null
    return { port: info.port, password: server.password() }
  },

  async getVlcSettings() {
    return { ...getVlcSettings(), hasPassword: store.get('vlcPassword') !== null }
  },

  async saveVlcSettings(settings) {
    store.set('vlc', { enabled: settings.enabled === true, port: Number(settings.port) || 8080 })
    if (typeof settings.password === 'string') store.setSecret('vlcPassword', settings.password)
    return true
  },

  async testVlc(settings) {
    const password = settings.password ?? store.getSecret('vlcPassword') ?? ''
    return testVlc(settings.port, password)
  },

  async testNotifications() {
    return testNotificationAccess()
  },

  async sendTestNotification() {
    return sendTestNotification()
  },

  async quitApp() {
    markQuitting()
    app.quit()
  },

  async spotifySignIn(clientId) {
    try {
      await spotifyAuth.signIn(clientId)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: errorText(e) }
    }
  },

  async spotifyState() {
    const state = spotifyAuth.state()
    return { clientId: state.clientId, signedIn: state.signedIn, redirectUri: spotifyAuth.REDIRECT_URI }
  },

  async spotifySignOut() {
    spotifyAuth.signOut()
  }
}

export function registerIpc(): void {
  const table = handlers as unknown as Record<string, (...args: unknown[]) => unknown>
  for (const name of calls) {
    ipcMain.handle(name, async (_event, ...args: unknown[]) => {
      try {
        return await table[name](...args)
      } catch (e) {
        log(`${name} failed: ${errorText(e)}`, 'ipc', LogLevel.WARN)
        throw e
      }
    })
  }
}
