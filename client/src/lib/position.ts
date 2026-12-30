import { useContext, useEffect, useState } from 'react'

import { MediaContext } from '@/contexts/MediaContext.tsx'

import type { Lyrics, PlaybackData } from '@/types/Playback.ts'

export function currentPosition(data: PlaybackData | null, anchor: number): number {
  if (!data) return 0
  const { current, total } = data.track.duration
  if (!data.isPlaying) return current
  const pos = current + (Date.now() - anchor)
  // Only clamp to a believable length. Browser video often reports no length,
  // or a stale one (e.g. a pre-roll ad), and clamping froze the elapsed time.
  if (total > 0 && pos <= total + 3000) return Math.min(total, pos)
  return pos
}

/** Whether the reported length can be trusted at this position */
export function hasKnownLength(data: PlaybackData | null, position: number) {
  const total = data?.track.duration.total ?? 0
  return total > 0 && position <= total + 3000
}

/** Index of the active synced lyric line */
export function activeLyricIndex(lyrics: Lyrics | null, positionMs: number) {
  const lines = lyrics?.synced
  if (!lines || lines.length === 0) return -1
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  // small lead so the line appears as it's sung, not after
  const p = positionMs + 250
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].t <= p) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

/** Current playback position, ticking locally without touching global state */
export function usePosition(intervalMs = 250) {
  const { playerData, anchorRef } = useContext(MediaContext)
  const [pos, setPos] = useState(() => currentPosition(playerData, anchorRef.current))

  useEffect(() => {
    setPos(currentPosition(playerData, anchorRef.current))
    if (!playerData?.isPlaying) return
    const t = setInterval(() => setPos(currentPosition(playerData, anchorRef.current)), intervalMs)
    return () => clearInterval(t)
  }, [playerData, anchorRef, intervalMs])

  return pos
}
