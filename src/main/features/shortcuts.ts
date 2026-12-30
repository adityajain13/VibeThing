import { app, dialog } from 'electron'
import fs from 'fs'
import path from 'path'

import * as store from '../core/store.js'
import { broadcast } from '../server/clients.js'

/** A program or command the CarThing can open on the PC */
export interface Shortcut {
  id: string
  command: string
}

const ID = /^[\w-]+$/
/** The picture of a shortcut that is not added yet; renamed to its id on add */
const NEW_ID = 'new'

function folder(): string {
  return path.join(app.getPath('userData'), 'shortcuts')
}

/** The picture file for an id, or null when the id could not be a file name */
function fileFor(id: string): string | null {
  return ID.test(id) ? path.join(folder(), `${id}.png`) : null
}

function validate(s: Shortcut): Shortcut {
  if (!s || typeof s.id !== 'string' || !ID.test(s.id)) throw new Error('A shortcut needs an id of letters, numbers, - or _')
  if (typeof s.command !== 'string' || !s.command.trim()) throw new Error('A shortcut needs a command')
  return { id: s.id, command: s.command }
}

export function list(): Shortcut[] {
  const stored = store.get<Shortcut[]>('shortcuts')
  return Array.isArray(stored) ? [...stored] : []
}

/** Where a shortcut's picture is, or null when it has none */
export function imagePath(id: string): string | null {
  const file = fileFor(id)
  return file && fs.existsSync(file) ? file : null
}

export function image(id: string): Buffer | null {
  const file = imagePath(id)
  return file ? fs.readFileSync(file) : null
}

/** Picks a PNG from disk and keeps it as the picture of `id` */
export async function pickImage(id: string): Promise<boolean> {
  const target = fileFor(id)
  if (!target) return false
  const res = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'PNG Image', extensions: ['png'] }]
  })
  if (res.canceled || !res.filePaths[0]) return false
  fs.mkdirSync(folder(), { recursive: true })
  fs.copyFileSync(res.filePaths[0], target)
  broadcast('apps', list())
  return true
}

function removeImageFile(id: string) {
  const file = imagePath(id)
  if (file) fs.rmSync(file, { force: true })
}

export function dropImage(id: string): void {
  removeImageFile(id)
  broadcast('apps', list())
}

export function add(shortcut: Shortcut): void {
  const clean = validate(shortcut)
  if (list().some(s => s.id === clean.id)) throw new Error(`A shortcut with id ${clean.id} already exists`)
  // the picture first: the CarThing asks for it as soon as it hears of the shortcut. No picture is fine.
  const from = fileFor(NEW_ID)
  const to = fileFor(clean.id)
  if (from && to && fs.existsSync(from)) fs.renameSync(from, to)
  store.set('shortcuts', [...list(), clean])
}

export function remove(id: string): void {
  store.set(
    'shortcuts',
    list().filter(s => s.id !== id)
  )
  removeImageFile(id)
}

export function update(shortcut: Shortcut): void {
  const clean = validate(shortcut)
  store.set(
    'shortcuts',
    list().map(s => (s.id === clean.id ? clean : s))
  )
}
