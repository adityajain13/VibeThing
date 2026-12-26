import TypedEmitter from 'typed-emitter'
import EventEmitter from 'events'

import { BasePlaybackHandler } from './BasePlaybackHandler.js'

import spotify from './spotify.js'
import native from './native.js'

import {
  PlaybackData,
  PlaybackHandlerEvents,
  QueueItem,
  RepeatMode
} from '../../types/Playback.js'
import { log } from '../utils.js'
import { getPlaybackHandlerConfig, setStorageValue } from '../storage.js'
import { gameWatcher } from '../game.js'

const handlers: BasePlaybackHandler[] = [spotify, native]

class PlaybackManager extends (EventEmitter as new () => TypedEmitter<PlaybackHandlerEvents>) {
  private currentHandler: BasePlaybackHandler | null = null

  constructor() {
    super()
    gameWatcher.on('change', () => {
      this.refresh().catch(() => {})
    })
  }

  /** While a game is running, show it in place of the music (or only when the music is paused) */
  private withGame(data: PlaybackData): PlaybackData {
    const game = gameWatcher.current
    if (!game) return data
    if (gameWatcher.override === 'idle' && data?.isPlaying) return data
    return {
      isPlaying: true,
      volume: data?.volume ?? 50,
      shuffle: false,
      repeat: 'off',
      track: {
        id: `game:${game.key}`,
        name: game.name,
        artists: [],
        album: '',
        duration: { current: 0, total: 0 }
      },
      supportedActions: data?.supportedActions.includes('volume') ? ['image', 'volume'] : ['image'],
      game: true
    }
  }

  private getHandler(name: string): BasePlaybackHandler {
    const handler = handlers.find(handler => handler.name === name)
    if (!handler) throw new Error(`Handler ${name} not found`)

    return handler
  }

  async setup(handlerName: string) {
    if (this.currentHandler) await this.cleanup()
    if (handlerName === 'none') return
    log(`Setting up handler ${handlerName}...`, 'Playback')

    const handler = this.getHandler(handlerName)
    const config = await getPlaybackHandlerConfig(handlerName)
    if (!handler.validateConfig(config)) {
      this.emit(
        'error',
        new Error(`Invalid config for handler ${handlerName}`)
      )
      return setStorageValue('playbackHandler', 'none')
    }

    handler.on('playback', data => this.emit('playback', this.withGame(data)))
    handler.on('open', () => this.emit('open', handlerName))
    handler.on('close', () => this.emit('close'))
    handler.on('error', error => this.emit('error', error))

    await handler.setup(config).catch(err => {
      log(
        `Failed to run handler setup for ${handlerName}: ${err}`,
        'Playback'
      )
    })

    this.emit(
      'playback',
      this.withGame(
        await handler.getPlayback().catch(err => {
          log(
            `Failed to get initial playback status for ${handlerName}: ${err}`,
            'Playback'
          )
          return null
        })
      )
    )

    this.currentHandler = handler
  }

  async validateConfig(
    handlerName: string,
    config: unknown
  ): Promise<boolean> {
    const handler = this.getHandler(handlerName)
    return handler.validateConfig(config)
  }

  requiresInternet(handlerName: string): boolean {
    const handler = this.getHandler(handlerName)
    return handler.requiresInternet
  }

  async cleanup() {
    if (!this.currentHandler) return
    this.emit('playback', this.withGame(null))
    await this.currentHandler.cleanup()
    this.currentHandler = null
  }

  async getPlayback(): Promise<PlaybackData> {
    return this.withGame(this.currentHandler ? await this.currentHandler.getPlayback() : null)
  }

  async play(): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.play()
  }

  async pause(): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.pause()
  }

  async setVolume(volume: number): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.setVolume(volume)
  }

  async next(): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.next()
  }

  async previous(): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.previous()
  }

  async shuffle(state: boolean): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.shuffle(state)
  }

  async repeat(state: RepeatMode): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.repeat(state)
  }

  async getImage(): Promise<Buffer | null> {
    if (gameWatcher.current && (await this.getPlayback())?.game) return gameWatcher.getImage()
    if (!this.currentHandler) return null
    return this.currentHandler.getImage()
  }

  async seek(positionMs: number): Promise<void> {
    if (!this.currentHandler) return
    return this.currentHandler.seek(Math.max(0, Math.round(positionMs)))
  }

  async getQueue(): Promise<QueueItem[]> {
    if (!this.currentHandler) return []
    return this.currentHandler.getQueue()
  }

  async setLiked(liked: boolean): Promise<boolean> {
    if (!this.currentHandler) return false
    return this.currentHandler.setLiked(liked)
  }

  /** Re-emit current playback state, e.g. after a change the source won't report */
  async refresh(): Promise<void> {
    this.emit('playback', this.withGame(this.currentHandler ? await this.currentHandler.getPlayback() : null))
  }
}

export const playbackManager = new PlaybackManager()
