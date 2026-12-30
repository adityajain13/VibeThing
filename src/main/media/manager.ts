import { EventEmitter } from 'events'

import { log, LogLevel } from '../core/log.js'
import { online } from '../core/net.js'
import { gameWatcher } from '../features/game.js'
import { SpotifySource } from './spotify.js'
import type { MediaCommand, MediaSource } from './source.js'
import { WindowsMediaSource } from './windowsMedia.js'
import type { PlaybackData, QueueItem } from './types.js'

export type SourceName = 'none' | 'native' | 'spotify'

const SCOPE = 'Media'
const RETRY_MS = 5000
const SIGNED_OUT = 'spotify_signed_out'

/** The setting value as a source name; anything unknown is 'none' */
export function parseSource(value: unknown): SourceName {
  return value === 'native' || value === 'spotify' ? value : 'none'
}

function create(name: Exclude<SourceName, 'none'>): MediaSource {
  return name === 'native' ? new WindowsMediaSource() : new SpotifySource()
}

/**
 * Owns exactly one media source. Switches are queued, so two sources never run
 * together. A source that closes is reopened after 5 s, and one that needs the
 * internet waits until the connection is back.
 */
class MediaManager extends EventEmitter {
  private source: MediaSource | null = null
  private wanted: SourceName = 'none'
  private chain: Promise<void> = Promise.resolve()
  private retry: NodeJS.Timeout | null = null

  constructor() {
    super()
    gameWatcher.on('change', () => void this.refresh())
  }

  /** While a game runs it is shown in place of the music, or only while the music is paused */
  private withGame(data: PlaybackData): PlaybackData {
    const game = gameWatcher.current
    if (!game) return data
    if (gameWatcher.override === 'idle' && data?.isPlaying) return data
    return {
      isPlaying: true,
      volume: data?.volume ?? 50,
      shuffle: false,
      repeat: 'off',
      track: { id: `game:${game.key}`, name: game.name, artists: [], album: '', duration: { current: 0, total: 0 } },
      supportedActions: data?.supportedActions.includes('volume') ? ['image', 'volume'] : ['image'],
      game: true
    }
  }

  /** Makes `name` the one source; resolves once it is open (or has failed) */
  use(name: SourceName): Promise<void> {
    this.wanted = name
    return this.enqueue(() => (this.wanted === name ? this.open(name) : Promise.resolve()))
  }

  /** Closes the source and cancels any retry */
  stop(): Promise<void> {
    this.wanted = 'none'
    this.cancelRetry()
    return this.enqueue(() => this.close())
  }

  async current(): Promise<PlaybackData> {
    return this.withGame(await this.music())
  }

  private async music(): Promise<PlaybackData> {
    if (!this.source) return null
    return this.source.current().catch(err => {
      log(`Couldn't read playback: ${err}`, SCOPE, LogLevel.WARN)
      return null
    })
  }

  /** Sends a command to the open source; does nothing when none is open */
  async command(c: MediaCommand): Promise<void> {
    await this.source?.command(c)
  }

  async image(): Promise<Buffer | null> {
    if (gameWatcher.current && (await this.current())?.game) return gameWatcher.getImage()
    if (!this.source) return null
    return this.source.image().catch(() => null)
  }

  async queue(): Promise<QueueItem[]> {
    if (!this.source) return []
    return this.source.queue().catch(() => [])
  }

  /** Sends the current state to listeners again */
  async refresh(): Promise<void> {
    this.emit('playback', await this.current())
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    const run = this.chain.then(job)
    this.chain = run.catch(() => undefined)
    return run
  }

  private async open(name: SourceName): Promise<void> {
    this.cancelRetry()
    await this.close()
    if (name === 'none') {
      this.emit('playback', this.withGame(null))
      return
    }

    const source = create(name)
    this.source = source
    source.on('playback', (data: PlaybackData) => {
      if (this.source === source) this.emit('playback', this.withGame(data))
    })
    source.on('close', () => this.onClose(source))
    source.on('error', (err: Error) => log(`${name} error: ${err.message}`, SCOPE, LogLevel.WARN))

    try {
      await source.start()
      if (this.source === source) log(`Opened with source ${name}`, SCOPE)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (this.source !== source) return
      if (message === SIGNED_OUT) {
        // retrying cannot help until the user signs in again
        log('Not signed in to Spotify; sign in from settings', SCOPE, LogLevel.WARN)
        await this.close()
        this.emit('playback', this.withGame(null))
        return
      }
      log(`Source ${name} failed to start: ${message}`, SCOPE, LogLevel.ERROR)
      this.onClose(source)
    }
  }

  private async close(): Promise<void> {
    const source = this.source
    this.source = null
    if (!source) return
    try {
      await source.stop()
    } catch (err) {
      log(`Source ${source.name} did not stop cleanly: ${err}`, SCOPE, LogLevel.WARN)
    }
  }

  private onClose(source: MediaSource) {
    if (this.source !== source) return
    log(`Source ${source.name} closed`, SCOPE, LogLevel.WARN)
    void this.close()
    this.emit('playback', this.withGame(null))
    if (this.wanted !== 'none') this.retryLater(this.wanted)
  }

  private retryLater(name: SourceName) {
    this.cancelRetry()
    this.retry = setTimeout(() => {
      this.retry = null
      void this.attempt(name)
    }, RETRY_MS)
  }

  private async attempt(name: SourceName) {
    if (this.wanted !== name) return
    if (name === 'spotify' && !(await online())) return this.retryLater(name)
    return this.use(name)
  }

  private cancelRetry() {
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
  }
}

export const media = new MediaManager()
