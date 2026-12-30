import type EventEmitter from 'events'

import type { PlaybackData, QueueItem, RepeatMode } from './types.js'

export type MediaCommand =
  | { do: 'play' | 'pause' | 'next' | 'previous' }
  | { do: 'volume'; value: number }
  | { do: 'seek'; ms: number }
  | { do: 'shuffle'; on: boolean }
  | { do: 'repeat'; mode: RepeatMode }
  | { do: 'like'; on: boolean }

/**
 * Something that knows what is playing and can control it.
 * Emits 'playback' with new data, 'close' when it stops working for good,
 * and 'error' for problems it can recover from.
 */
export interface MediaSource extends EventEmitter {
  name: string
  needsInternet: boolean
  start(): Promise<void>
  stop(): Promise<void>
  current(): Promise<PlaybackData>
  command(c: MediaCommand): Promise<void>
  image(): Promise<Buffer | null>
  queue(): Promise<QueueItem[]>
}
