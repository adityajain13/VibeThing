import { app } from 'electron'
import path from 'path'

export function userFile(...parts: string[]): string {
  return path.join(app.getPath('userData'), ...parts)
}

export function resourceFile(...parts: string[]): string {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'resources')
    : path.join(app.getAppPath(), 'resources')
  return path.join(base, ...parts)
}
