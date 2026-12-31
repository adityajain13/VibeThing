import TypedEmitter from 'typed-emitter'
import EventEmitter from 'events'
import fs from 'fs'
import path from 'path'
import axios from 'axios'

import { minecraftIcon } from './minecraft.js'
import { windowsHelper } from './windowsHelper.js'
import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'

/**
 * Watches the PC for a running game so the Now playing widget can show it
 * instead of the music. Steam games come from the Steam registry, other games
 * from Windows' Game Bar list.
 */

export type CurrentGame = {
  key: string
  name: string
  source: 'steam' | 'exe'
  steamId?: string
  icon?: string
  /** Set for Minecraft: the Java it runs in */
  javaPath?: string
}

type GameEvents = {
  change: () => void
}

export interface GameResponse {
  ok: boolean
  steamPath?: string
  steam?: { id: string; name: string }[]
  others?: { path: string; name: string; icon?: string | null }[]
  /** Games running inside Java. The program file only says which Java it is, so these go by their window. */
  java?: { path: string; title: string; minecraft: boolean; icon?: string | null }[]
  error?: string
}

const DEFAULT_IGNORE =
  'Wallpaper Engine, Lossless Scaling, SteamVR, Steamworks Common Redistributables'
const POLL_MS = 5000

export function splitList(value: string): string[] {
  return value
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
}

export function pickGame(res: GameResponse, ignore: string[]): CurrentGame | null {
  for (const app of res.steam ?? []) {
    const name = app.name.toLowerCase()
    if (ignore.includes(name) || ignore.includes(app.id.toLowerCase())) continue
    return { key: 'steam:' + app.id, name: app.name, source: 'steam', steamId: app.id }
  }

  for (const proc of res.others ?? []) {
    const name = proc.name.toLowerCase()
    const exe = path.win32.basename(proc.path).toLowerCase()
    const exeNoExt = exe.replace(/\.exe$/, '')
    const full = proc.path.toLowerCase().replace(/\//g, '\\')
    // Steam games are handled above, so an ignored one must not come back here
    if (full.includes('\\steamapps\\')) continue
    if (ignore.includes(name) || ignore.includes(exe) || ignore.includes(exeNoExt)) continue
    return {
      key: 'exe:' + full,
      name: proc.name,
      source: 'exe',
      icon: proc.icon ?? undefined
    }
  }

  for (const proc of res.java ?? []) {
    const minecraft = proc.minecraft || /^minecraft\b/i.test(proc.title)
    // the title also holds the version and the world: "Minecraft* 1.21.4 - Singleplayer"
    const name = minecraft ? 'Minecraft' : proc.title.trim()
    if (!name || ignore.includes(name.toLowerCase())) continue
    return {
      key: 'java:' + name.toLowerCase(),
      name,
      source: 'exe',
      icon: proc.icon ?? undefined,
      ...(minecraft ? { javaPath: proc.path } : {})
    }
  }

  return null
}

async function readArt(file: string): Promise<Buffer | null> {
  return fs.promises.readFile(file).catch(() => null)
}

/** Steam's cached art: `<id>_<file>`, `<id>/<file>`, or inside a hashed subfolder of `<id>` */
async function findCachedArt(dir: string, id: string, file: string): Promise<Buffer | null> {
  const direct = [path.join(dir, `${id}_${file}`), path.join(dir, id, file)]
  for (const candidate of direct) {
    const buf = await readArt(candidate)
    if (buf) return buf
  }

  const sub = path.join(dir, id)
  const entries = await fs.promises.readdir(sub, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const buf = await readArt(path.join(sub, entry.name, file))
    if (buf) return buf
  }

  return null
}

class GameWatcher extends (EventEmitter as new () => TypedEmitter<GameEvents>) {
  private timer: NodeJS.Timeout | null = null
  private polling = false
  private warned = false
  private steamPath = ''
  private currentGame: CurrentGame | null = null
  private lastOverride: 'always' | 'idle' | null = null
  private images = new Map<string, Buffer | null>()

  /** The game to show, or null when none is running (or game mode is off) */
  get current(): CurrentGame | null {
    return this.currentGame
  }

  /** 'always' shows the game even when music plays; 'idle' only when music is paused */
  get override(): 'always' | 'idle' {
    return store.get('gameOverride') === 'idle' ? 'idle' : 'always'
  }

  start() {
    if (!windowsHelper.supported || this.timer) return
    void this.poll()
    this.timer = setInterval(() => void this.poll(), POLL_MS)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async poll() {
    if (this.polling) return
    this.polling = true
    try {
      const gameMode = store.get('gameMode') !== false
      const rawIgnore = store.get('gameIgnore')
      const ignore = splitList(typeof rawIgnore === 'string' ? rawIgnore : DEFAULT_IGNORE)
      const override = this.override

      let picked: CurrentGame | null = null
      if (gameMode) {
        const res = await windowsHelper.call<GameResponse>('game')
        if (!res?.ok) {
          if (!this.warned) {
            log(
              `Couldn't read running games: ${res?.error ?? 'helper not responding'}`,
              'Game',
              LogLevel.WARN
            )
            this.warned = true
          }
          return
        }
        this.warned = false
        if (res.steamPath) this.steamPath = res.steamPath
        picked = pickGame(res, ignore)
      }

      const changed = (picked?.key ?? null) !== (this.currentGame?.key ?? null)
      const overrideChanged = override !== this.lastOverride
      this.lastOverride = override
      if (!changed && !overrideChanged) return

      this.currentGame = picked
      if (changed) log(picked ? `Playing ${picked.name}` : 'No game running', 'Game')
      this.emit('change')
    } catch (err) {
      log(`Game check failed: ${err}`, 'Game', LogLevel.WARN)
    } finally {
      this.polling = false
    }
  }

  /** Cover art for the current game: Steam's cached header, a Steam CDN download, or the exe icon */
  async getImage(): Promise<Buffer | null> {
    const game = this.currentGame
    if (!game) return null
    if (this.images.has(game.key)) return this.images.get(game.key) ?? null

    let image: Buffer | null = null
    if (game.source === 'steam' && game.steamId) {
      image = await this.steamImage(game.steamId)
    } else if (game.javaPath) {
      image = await minecraftIcon(game.javaPath)
    }
    if (!image && game.icon) {
      image = Buffer.from(game.icon, 'base64')
    }

    this.images.set(game.key, image)
    return image
  }

  private async steamImage(id: string): Promise<Buffer | null> {
    const dir = path.join(this.steamPath, 'appcache', 'librarycache')
    for (const file of ['header.jpg', 'library_600x900.jpg']) {
      const buf = await findCachedArt(dir, id, file)
      if (buf) return buf
    }

    try {
      const res = await axios.get(
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`,
        { responseType: 'arraybuffer', timeout: 5000 }
      )
      return Buffer.from(res.data)
    } catch {
      return null
    }
  }
}

export const gameWatcher = new GameWatcher()
