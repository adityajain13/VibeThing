import electronUpdater from 'electron-updater'
import { app } from 'electron'
import axios from 'axios'
import fs from 'fs'
import path from 'path'
import { EventEmitter } from 'events'

import { getStorageValue } from './storage.js'
import { log, LogLevel } from './utils.js'
import { isNewer } from './versions.js'

const { autoUpdater } = electronUpdater

export const RELEASES_PAGE = 'https://github.com/adityajain13/VibeThing/releases'
const LATEST_API = 'https://api.github.com/repos/adityajain13/VibeThing/releases/latest'
const FIRST_CHECK_DELAY = 15 * 1000
const CHECK_INTERVAL = 6 * 60 * 60 * 1000

export type UpdateState = {
  status: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error'
  version?: string
  percent?: number
  error?: string
  url?: string
  canInstall: boolean
  // the app's folder needs Windows' permission to be written, so the install asks first
  needsPermission: boolean
}

// an installed copy has the uninstaller next to it; a portable zip doesn't
function canInstall(): boolean {
  return (
    process.platform === 'win32' &&
    app.isPackaged &&
    fs.existsSync(path.join(path.dirname(app.getPath('exe')), 'Uninstall VibeThing.exe'))
  )
}

// fs.accessSync is not reliable on Windows, so a real file is made and removed next to the app
function folderWritable(dir: string): boolean {
  const probe = path.join(dir, `.vibething-write-test-${process.pid}`)
  try {
    fs.writeFileSync(probe, '')
    fs.unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

function needsPermission(): boolean {
  return (
    process.platform === 'win32' &&
    app.isPackaged &&
    !folderWritable(path.dirname(app.getPath('exe')))
  )
}

// keeps the message short enough for the settings page and the banner
function describeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  const firstLine = message.split('\n')[0].trim() || 'unknown error'
  return firstLine.length > 160 ? `${firstLine.slice(0, 157)}...` : firstLine
}

class Updater extends EventEmitter {
  private current: UpdateState = { status: 'idle', canInstall: false, needsPermission: false }
  private started = false
  private checking = false
  private handlersRegistered = false
  private lastPercent = -1
  private permission = false

  get state(): UpdateState {
    return { ...this.current }
  }

  start() {
    if (!app.isPackaged || this.started) return
    this.started = true

    setTimeout(() => this.autoCheck(), FIRST_CHECK_DELAY)
    setInterval(() => this.autoCheck(), CHECK_INTERVAL)
  }

  private autoCheck() {
    this.check(false)
  }

  // automatic checks respect the autoUpdate setting; manual checks always run
  async check(manual = false): Promise<UpdateState> {
    if (!app.isPackaged) return this.state
    if (!manual && getStorageValue('autoUpdate') === false) return this.state
    if (this.checking) return this.state
    if (this.current.status === 'downloading' || this.current.status === 'ready')
      return this.state

    this.checking = true
    try {
      // with automatic installs off, a manual check only points at the release
      if (canInstall() && getStorageValue('autoUpdate') !== false) await this.checkInstalled()
      else await this.checkRelease()
    } catch (err) {
      this.fail(err)
    } finally {
      this.checking = false
    }
    return this.state
  }

  private async checkInstalled() {
    autoUpdater.autoDownload = true
    // Only when the folder is writable without Windows' permission. Otherwise the install waits for
    // "Restart now", so the permission prompt never appears while quitting or shutting down.
    this.permission = needsPermission()
    autoUpdater.autoInstallOnAppQuit = !this.permission
    autoUpdater.disableDifferentialDownload = true
    autoUpdater.allowPrerelease = false
    autoUpdater.logger = null
    this.registerHandlers()

    await autoUpdater.checkForUpdates()
  }

  private async checkRelease() {
    this.update('checking')

    const res = await axios.get(LATEST_API, {
      timeout: 10000,
      headers: { accept: 'application/vnd.github+json' }
    })
    const tag: string = typeof res.data?.tag_name === 'string' ? res.data.tag_name : ''

    if (!isNewer(tag, app.getVersion())) {
      this.update('current')
      return
    }

    const htmlUrl: unknown = res.data?.html_url
    const url =
      typeof htmlUrl === 'string' && htmlUrl.startsWith('https://github.com/adityajain13/VibeThing/')
        ? htmlUrl
        : RELEASES_PAGE

    this.update('available', { version: tag.replace(/^v/, ''), url })
  }

  // listeners are added once, the first time an installed copy checks
  private registerHandlers() {
    if (this.handlersRegistered) return
    this.handlersRegistered = true

    autoUpdater.on('checking-for-update', () => this.update('checking'))

    autoUpdater.on('update-available', info => {
      this.lastPercent = 0
      this.update('downloading', { version: info.version, percent: 0 })
    })

    autoUpdater.on('download-progress', progress => {
      const percent = Math.round(progress.percent)
      if (percent === this.lastPercent) return
      this.lastPercent = percent
      this.update('downloading', { version: this.current.version, percent })
    })

    autoUpdater.on('update-downloaded', info => {
      this.update('ready', { version: info.version })
    })

    autoUpdater.on('update-not-available', () => this.update('current'))

    autoUpdater.on('error', err => this.fail(err))
  }

  // only ever called from the install button, once the update is downloaded
  install() {
    if (this.current.status !== 'ready') return
    // quitAndInstall quits the app itself (app.quit, which the window close
    // doesn't block), then runs the silent installer and starts the app again
    autoUpdater.quitAndInstall(true, true)
  }

  private update(status: UpdateState['status'], extra: Partial<UpdateState> = {}) {
    this.current = {
      status,
      canInstall: canInstall(),
      needsPermission: this.permission,
      ...extra
    }
    this.emit('change', this.state)
  }

  private fail(err: unknown) {
    const message = describeError(err)
    // electron-updater reports a failed check both as an event and a rejection
    if (this.current.status === 'error' && this.current.error === message) return
    log(`Update check failed: ${message}`, 'Updater', LogLevel.WARN)
    this.update('error', { error: message })
  }
}

export const updater = new Updater()
