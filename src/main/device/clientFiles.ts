import { app, dialog } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'
import { extractZip } from '../core/platform.js'
import { userFile } from '../core/paths.js'

const SCOPE = 'client'

function customDir(): string {
  return userFile('customClient')
}

function hasIndex(dir: string): boolean {
  return fs.existsSync(path.join(dir, 'index.html'))
}

function bundledDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'client')
    : path.join(app.getAppPath(), 'client', 'dist')
}

export function hasCustom(): boolean {
  return hasIndex(customDir())
}

// A custom client only wins in developer mode.
function activeCustom(): string | null {
  return store.get<boolean>('devMode') === true && hasCustom() ? customDir() : null
}

export function clientDir(): string {
  const custom = activeCustom()
  if (custom) return custom
  const bundled = bundledDir()
  if (!hasIndex(bundled)) throw new Error('webapp_not_bundled')
  return bundled
}

// Same as clientDir() without throwing: where the preview page should read from.
export function previewDir(): string | null {
  const custom = activeCustom()
  if (custom) return custom
  const bundled = bundledDir()
  return hasIndex(bundled) ? bundled : null
}

// Returns false when the user cancels the dialog.
export async function importCustom(): Promise<boolean> {
  const picked = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Zip archive', extensions: ['zip'] }]
  })
  if (picked.canceled || picked.filePaths.length === 0) return false

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-client-'))
  const staged = path.join(workDir, 'client')
  fs.mkdirSync(staged)
  try {
    await extractZip(picked.filePaths[0], staged)
  } catch (e) {
    fs.rmSync(workDir, { recursive: true, force: true })
    log(`Could not unpack the client: ${e instanceof Error ? e.message : String(e)}`, SCOPE, LogLevel.ERROR)
    throw new Error('extract_failed')
  }

  if (!hasIndex(staged)) {
    fs.rmSync(workDir, { recursive: true, force: true })
    throw new Error('invalid_custom_client')
  }

  fs.rmSync(customDir(), { recursive: true, force: true })
  // copy, not rename: the temp folder may be on another drive than userData
  fs.cpSync(staged, customDir(), { recursive: true })
  fs.rmSync(workDir, { recursive: true, force: true })
  log('Imported custom client', SCOPE)
  return true
}

export function removeCustom(): void {
  fs.rmSync(customDir(), { recursive: true, force: true })
  log('Removed custom client', SCOPE)
}
