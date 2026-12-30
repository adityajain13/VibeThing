import { app, dialog } from 'electron'
import fs from 'fs'
import path from 'path'

import { log, LogLevel } from '../core/log.js'
import { broadcast } from '../server/clients.js'

export interface ScreensaverResult {
  success: boolean
  error?: 'size_limit_exceeded' | 'file_read_error' | 'save_error'
  message?: string
}

const MAX_BYTES = 5 * 1024 * 1024

function target(): string {
  return path.join(app.getPath('userData'), 'screensaver', 'image.png')
}

export function hasImage(): boolean {
  return fs.existsSync(target())
}

export function image(): Buffer | null {
  return hasImage() ? fs.readFileSync(target()) : null
}

/** Picks a picture for the screensaver. It is stored as image.png whatever its format. */
export async function pickImage(): Promise<ScreensaverResult> {
  const res = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Image Files', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
  })
  if (res.canceled || !res.filePaths[0]) return { success: false }
  const source = res.filePaths[0]

  let size: number
  try {
    size = fs.statSync(source).size
  } catch (err) {
    log(`Couldn't read the screensaver image: ${err}`, 'Screensaver', LogLevel.WARN)
    return { success: false, error: 'file_read_error', message: 'Could not read the image file.' }
  }
  if (size > MAX_BYTES) {
    return {
      success: false,
      error: 'size_limit_exceeded',
      message: 'Image size exceeds the 5MB limit. Please select a smaller image.'
    }
  }

  try {
    fs.mkdirSync(path.dirname(target()), { recursive: true })
    fs.copyFileSync(source, target())
  } catch (err) {
    log(`Couldn't save the screensaver image: ${err}`, 'Screensaver', LogLevel.ERROR)
    return { success: false, error: 'save_error', message: 'Could not save the image file.' }
  }
  broadcast('screensaver', null, 'update')
  return { success: true }
}

export function removeImage(): void {
  fs.rmSync(target(), { force: true })
  broadcast('screensaver', null, 'removed')
}
