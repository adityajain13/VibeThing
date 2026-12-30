import axios from 'axios'
import { app } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { pipeline } from 'stream/promises'
import { log, LogLevel } from '../core/log.js'
import { extractZip, isWindows, run } from '../core/platform.js'
import { userFile } from '../core/paths.js'

const SCOPE = 'adb'
const TIMEOUT_MS = 15000

const DOWNLOAD_URL = isWindows
  ? 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip'
  : 'https://dl.google.com/android/repository/platform-tools-latest-linux.zip'

function coded(code: string, cause?: unknown): Error {
  if (cause !== undefined) {
    log(`${code}: ${cause instanceof Error ? cause.message : String(cause)}`, SCOPE, LogLevel.ERROR)
  }
  return new Error(code)
}

let resolved: string | null = null
let downloading: Promise<string> | null = null

async function worksAt(bin: string): Promise<boolean> {
  try {
    await run(bin, ['version'], { timeoutMs: 10000 })
    return true
  } catch {
    return false
  }
}

function bundledBinary(): string {
  return userFile('platform-tools', isWindows ? 'adb.exe' : 'adb')
}

async function download(): Promise<string> {
  if (process.platform !== 'win32' && process.platform !== 'linux') throw coded('adb_platform_not_found')
  log('Downloading ADB...', SCOPE)
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibething-adb-'))
  const zipPath = path.join(workDir, 'platform-tools.zip')
  try {
    const response = await axios.get<NodeJS.ReadableStream>(DOWNLOAD_URL, {
      responseType: 'stream',
      timeout: 120000
    })
    await pipeline(response.data, fs.createWriteStream(zipPath))
  } catch (e) {
    throw coded('adb_download_failed', e)
  }
  log('Downloaded ADB!', SCOPE)

  const target = userFile('platform-tools')
  try {
    fs.rmSync(target, { recursive: true, force: true })
    await extractZip(zipPath, app.getPath('userData'))
  } catch (e) {
    throw coded('adb_extract_failed', e)
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true })
  }
  log('Extracted ADB!', SCOPE)

  const bin = bundledBinary()
  if (!(await worksAt(bin))) throw coded('adb_extract_failed', `${bin} does not run`)
  return bin
}

// Lookup: system adb on PATH, then the copy in userData, then a download.
// Concurrent callers share one download; a failed one is retried next time.
export async function adbPath(): Promise<string> {
  if (resolved) return resolved

  if (await worksAt('adb')) {
    log('Using system adb', SCOPE)
    resolved = 'adb'
    return resolved
  }

  const bundled = bundledBinary()
  if (fs.existsSync(bundled) && (await worksAt(bundled))) {
    log(`Using downloaded ADB from path: "${bundled}"`, SCOPE)
    resolved = bundled
    return resolved
  }

  if (!downloading) {
    downloading = download()
      .then(bin => {
        resolved = bin
        return bin
      })
      .finally(() => {
        downloading = null
      })
  }
  return downloading
}

export async function adb(args: string[], opts: { timeoutMs?: number } = {}): Promise<string> {
  const bin = await adbPath()
  return run(bin, args, { timeoutMs: opts.timeoutMs ?? TIMEOUT_MS })
}

export function deviceShell(serial: string, script: string): Promise<string> {
  // The script is one argument: adb hands it to the device's shell as is.
  return adb(['-s', serial, 'shell', script])
}
