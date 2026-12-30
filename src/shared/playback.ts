// What the PC tells the CarThing about the music. Both sides read this file.

/** 'on' repeats the album or playlist, 'one' the song */
export type RepeatMode = 'off' | 'on' | 'one'

/** What the current source can do; the CarThing only shows buttons for these */
export type Action = 'play' | 'pause' | 'next' | 'previous' | 'seek' | 'volume' | 'shuffle' | 'repeat' | 'like' | 'queue' | 'image'

export interface Track {
  name: string
  artists: string[]
  album: string
  /** Position and length in ms; a length of 0 means unknown */
  duration: { current: number; total: number }
  /** Tells two songs with the same name apart, e.g. a Spotify URI */
  id?: string
  liked?: boolean
}

export interface Playback {
  track: Track
  isPlaying: boolean
  /** 0 to 100 */
  volume: number
  shuffle: boolean
  repeat: RepeatMode
  supportedActions: Action[]
  /** A PC game is shown instead of music */
  game?: boolean
}

export interface QueueItem {
  name: string
  artists: string[]
  /** A data URL */
  image?: string
}
