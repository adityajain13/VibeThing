export type { Action, Playback as PlaybackData, QueueItem, RepeatMode } from '../../../src/shared/playback.ts'

/** One synced line and when it starts, in ms */
export interface LyricLine {
  t: number
  text: string
}

export interface Lyrics {
  key: string
  synced: LyricLine[] | null
  plain: string | null
  instrumental: boolean
}
