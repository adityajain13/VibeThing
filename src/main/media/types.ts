import type { Playback, Track } from '../../shared/playback.js'

export type { Action, QueueItem, RepeatMode } from '../../shared/playback.js'
export type PlaybackTrack = Track
/** null: nothing is playing */
export type PlaybackData = Playback | null
