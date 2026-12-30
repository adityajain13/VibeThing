import { app, safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import { log, LogLevel } from './log.js'

type Listener = (value: unknown) => void | Promise<void>
type Data = Record<string, unknown>

let data: Data | null = null
const listeners = new Map<string, Set<Listener>>()

function file(): string {
  return path.join(app.getPath('userData'), 'storage.json')
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export function load(): void {
  const target = file()
  data = {}
  if (!fs.existsSync(target)) return
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(target, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('settings file is not an object')
    }
    data = parsed as Data
  } catch (e) {
    data = {}
    try {
      fs.copyFileSync(target, path.join(path.dirname(target), 'storage.broken.json'))
    } catch {
      // nothing more to keep
    }
    log(`Settings could not be read, starting empty: ${errorText(e)}`, 'store', LogLevel.ERROR)
  }
}

function state(): Data {
  if (!data) load()
  return data as Data
}

function save(): void {
  const target = file()
  try {
    fs.writeFileSync(target + '.tmp', JSON.stringify(state(), null, 2))
    fs.renameSync(target + '.tmp', target)
  } catch (e) {
    log(`Could not save settings: ${errorText(e)}`, 'store', LogLevel.ERROR)
  }
}

function notify(key: string, value: unknown): void {
  for (const fn of listeners.get(key) ?? []) {
    const onError = (e: unknown): void => {
      log(`Settings listener for "${key}" failed: ${errorText(e)}`, 'store', LogLevel.ERROR)
    }
    try {
      const result = fn(value)
      if (result && typeof (result as Promise<void>).catch === 'function') {
        ;(result as Promise<void>).catch(onError)
      }
    } catch (e) {
      onError(e)
    }
  }
}

export function get<T = unknown>(key: string): T | null {
  const value = state()[key]
  return value === undefined ? null : (value as T)
}

export function set(key: string, value: unknown): void {
  if (value === undefined) delete state()[key]
  else state()[key] = value
  save()
  notify(key, value)
}

export function getSecret(key: string): string | null {
  const stored = get<string>(key)
  if (stored === null) return null
  if (!safeStorage.isEncryptionAvailable()) return stored
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'hex'))
  } catch (e) {
    log(`Could not decrypt "${key}", removing it: ${errorText(e)}`, 'store', LogLevel.WARN)
    set(key, undefined)
    return null
  }
}

export function setSecret(key: string, value: string): void {
  if (!safeStorage.isEncryptionAvailable()) {
    set(key, value)
    return
  }
  set(key, safeStorage.encryptString(value).toString('hex'))
}

export function onChange(key: string, fn: Listener): () => void {
  let set_ = listeners.get(key)
  if (!set_) {
    set_ = new Set()
    listeners.set(key, set_)
  }
  set_.add(fn)
  return () => {
    listeners.get(key)?.delete(fn)
  }
}
