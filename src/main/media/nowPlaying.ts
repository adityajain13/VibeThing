import { createRequire } from 'node:module'

import { log, LogLevel } from '../core/log.js'
import type { Action, PlaybackData, RepeatMode } from './types.js'

/** Only the fields of the NowPlaying addon's events that we use */
export interface NowPlayingEvent {
  trackName?: string
  artist?: string[]
  album?: string
  id?: string
  thumbnail?: string
  isPlaying: boolean
  volume: number
  shuffleState?: boolean
  /** "off", "all" or "track" */
  repeatState?: string
  /** 100 ns units */
  trackProgress?: number
  /** 100 ns units */
  trackDuration?: number
  playbackRate?: number
  canChangeVolume: boolean
  canSkip: boolean
  canFastForward: boolean
}

export interface NowPlayingInstance {
  subscribe(): Promise<void>
  unsubscribe(): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  nextTrack(): Promise<void>
  previousTrack(): Promise<void>
  seekTo(positionMs: number): Promise<void>
  setVolume(volume: number): Promise<void>
  setShuffle(shuffle: boolean): Promise<void>
}

export interface NowPlayingAddon {
  NowPlaying: new (callback: (event: NowPlayingEvent) => void) => NowPlayingInstance
}

/** The addon counts time in 100 ns units */
const UNITS_PER_MS = 10000

const REPEAT: Record<string, RepeatMode> = { off: 'off', all: 'on', track: 'one' }

/**
 * Addon event as app data. Returns null when the event has no track, which is
 * how the addon says Windows has nothing playing. A paused track still has one.
 */
export function toPlayback(event: NowPlayingEvent, canFetchArt: boolean): PlaybackData {
  if (!event.trackName) return null
  const artists = event.artist ?? []
  const supportedActions: Action[] = ['play', 'pause']
  if (event.canChangeVolume) supportedActions.push('volume')
  if (event.canSkip) supportedActions.push('next', 'previous')
  // without addon art, Windows' own media controls may still have it
  if (event.thumbnail || canFetchArt) supportedActions.push('image')
  if (event.canFastForward && event.trackDuration) supportedActions.push('seek')

  return {
    isPlaying: event.isPlaying,
    volume: event.volume,
    shuffle: event.shuffleState ?? false,
    repeat: REPEAT[event.repeatState ?? 'off'] ?? 'off',
    track: {
      id: event.id ?? `${event.trackName}::${artists.join(',')}`,
      name: event.trackName,
      artists,
      album: event.album ?? '',
      duration: {
        current: (event.trackProgress ?? 0) / UNITS_PER_MS,
        total: (event.trackDuration ?? 0) / UNITS_PER_MS
      }
    },
    supportedActions
  }
}

let warned = false

/** The optional Windows addon. Logs once when it is missing, so a broken install does not flood the log. */
export function loadAddon(): NowPlayingAddon | null {
  const fail = (why: string) => {
    if (!warned) log(`Windows media controls unavailable: ${why}`, 'Native', LogLevel.ERROR)
    warned = true
    return null
  }
  if (process.platform !== 'win32') return fail('this app only supports the addon on Windows')
  if (process.arch !== 'x64') return fail(`no addon for ${process.arch}`)
  try {
    const require = createRequire(import.meta.url)
    return require('node-nowplaying-win32-x64-msvc') as NowPlayingAddon
  } catch (err) {
    return fail(`could not load the addon (${err instanceof Error ? err.message : String(err)})`)
  }
}
