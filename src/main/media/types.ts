export type RepeatMode = 'off' | 'on' | 'one'

export type Action =
  | 'play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'shuffle'
  | 'repeat'
  | 'volume'
  | 'image'
  | 'seek'
  | 'queue'
  | 'like'

export interface PlaybackTrack {
  /** Stable identifier for the item, e.g. a Spotify URI */
  id?: string
  liked?: boolean
  name: string
  artists: string[]
  album: string
  duration: {
    current: number
    total: number
  }
}

export type PlaybackData = {
  isPlaying: boolean
  volume: number
  shuffle: boolean
  repeat: RepeatMode
  track: PlaybackTrack
  supportedActions: Action[]
  /** A PC game is shown instead of music */
  game?: boolean
} | null

export interface QueueItem {
  name: string
  artists: string[]
  image?: string
}
