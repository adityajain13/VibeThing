import type { PlaybackData } from './types.js'

/** What Windows itself reports for the current media session (see windowsHelper) */
export interface WindowsTimeline {
  ok: boolean
  session?: boolean
  error?: string
  app?: string
  title?: string
  status?: string
  rate?: number
  start?: number
  end?: number
  position?: number
  updated?: number
  now?: number
  thumb?: boolean
}

export interface Timeline {
  title: string
  app: string | null
  duration: number
  position: number
  playing: boolean
  /** Date.now() when this was read */
  at: number
}

/** Timelines older than this are not applied to addon data */
export const TIMELINE_MAX_AGE_MS = 5000

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Titles are compared loosely: browsers pad or change case */
export function normTitle(title: string | null | undefined): string {
  return (title ?? '').trim().toLowerCase()
}

export function sameTrack(a: string | null | undefined, b: string | null | undefined): boolean {
  return normTitle(a) === normTitle(b)
}

/**
 * Windows' timeline as ms for the track named `title`, or null when Windows
 * has no usable session for it. Windows gives the position as of `updated`,
 * so a playing track is moved forward to `now`.
 */
export function readTimeline(t: WindowsTimeline, title: string, now: number): Timeline | null {
  if (!t.ok || !t.session || !sameTrack(t.title, title) || !t.end) return null
  const start = t.start ?? 0
  if (t.end <= start) return null
  const duration = t.end - start
  const playing = t.status === 'Playing'
  let position = (t.position ?? 0) - start
  if (playing && t.updated && t.now) position += Math.max(0, t.now - t.updated) * (t.rate || 1)
  position = clamp(position, 0, duration)
  return { title, app: t.app ?? null, duration, position, playing, at: now }
}

/** Where the timeline says the track is at `now` */
export function positionAt(tl: Timeline, now: number): number {
  return Math.min(tl.duration, tl.position + (tl.playing ? now - tl.at : 0))
}

/**
 * The position moves on its own between pushes, so a push only matters when the
 * CarThing would otherwise show something visibly wrong (length changed, or
 * the position is more than 2 s off what it predicts).
 */
export function needsPush(
  last: { duration: number; position: number; at: number } | null,
  duration: number,
  position: number,
  playing: boolean,
  now: number
): boolean {
  if (!last) return true
  const predicted = last.position + (playing ? now - last.at : 0)
  return Math.abs(last.duration - duration) > 1000 || Math.abs(predicted - position) > 2000
}

/**
 * Addon progress advanced from when the event arrived. Browsers may report
 * progress only once, so a client asking later must not get a stale time.
 */
export function advanceProgress(current: number, total: number, elapsedMs: number, rate: number): number {
  const advanced = current + elapsedMs * rate
  return total > 0 ? Math.min(total, advanced) : advanced
}

/** Copy of addon data with length and position taken from Windows, when it is the same, fresh track */
export function overlayTimeline(data: NonNullable<PlaybackData>, tl: Timeline | null, now: number): NonNullable<PlaybackData> {
  if (!tl || !sameTrack(tl.title, data.track.name) || now - tl.at > TIMELINE_MAX_AGE_MS) return data
  return {
    ...data,
    track: {
      ...data.track,
      duration: {
        total: tl.duration,
        current: positionAt(tl, now)
      }
    }
  }
}
