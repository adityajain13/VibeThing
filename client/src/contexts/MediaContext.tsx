import React, { createContext, useContext, useEffect, useRef, useState } from 'react'

import { ConfigContext } from './ConfigContext.tsx'

import { send, useLink, useMessage } from '@/lib/link.ts'
import { currentPosition } from '@/lib/position.ts'
import { applyAccent, extractAccent, FALLBACK_ACCENT, hexToRgb } from '@/lib/accent.ts'

import { Action, Lyrics, PlaybackData, QueueItem, RepeatMode } from '@/types/Playback.ts'

interface MediaContextProps {
  image: string | null
  playerData: PlaybackData | null
  playerDataRef: React.MutableRefObject<PlaybackData | null>
  /** Wall-clock time the current position was reported, for local ticking */
  anchorRef: React.MutableRefObject<number>
  lyrics: Lyrics | null
  queue: QueueItem[] | null
  volume: number
  volumeChangedAt: number
  supports: (action: Action) => boolean
  actions: {
    playPause: () => void
    skipForward: () => void
    skipBackward: () => void
    setVolume: (volume: number) => void
    changeVolume: (direction: 1 | -1) => void
    shuffle: (state: boolean) => void
    repeat: (state: RepeatMode) => void
    seek: (positionMs: number) => void
    seekBy: (deltaMs: number) => void
    toggleLike: () => void
    requestQueue: () => void
  }
}

const noop = () => {}

const MediaContext = createContext<MediaContextProps>({
  image: null,
  playerData: null,
  playerDataRef: { current: null },
  anchorRef: { current: 0 },
  lyrics: null,
  queue: null,
  volume: 0,
  volumeChangedAt: 0,
  supports: () => false,
  actions: {
    playPause: noop,
    skipForward: noop,
    skipBackward: noop,
    setVolume: noop,
    changeVolume: noop,
    shuffle: noop,
    repeat: noop,
    seek: noop,
    seekBy: noop,
    toggleLike: noop,
    requestQueue: noop
  }
})

function trackKey(d: PlaybackData | null) {
  if (!d) return null
  return d.track.id ?? `${d.track.name}::${d.track.artists.join(',')}`
}

/** How long a play/pause tap holds off the PC's echo of the old state */
const PLAY_LOCK_MS = 1500
/** How long a local volume change holds off the PC's echo of the old volume */
const VOLUME_LOCK_MS = 1500
/** Knob spins fire many events; the latest volume goes out at most this often */
const VOLUME_SEND_MS = 120
/** Covers can arrive late, so ask again this often, this many times */
const COVER_RETRY_MS = 3000
const COVER_TRIES = 6
/** Browsers swap the title before the artwork, so check again after these */
const COVER_RECHECK_MS = [2500, 7000]

const MediaContextProvider = ({ children }: { children: React.ReactNode }) => {
  const { ready } = useLink()
  const config = useContext(ConfigContext)

  const [playerData, setPlayerDataState] = useState<PlaybackData | null>(null)
  const playerDataRef = useRef<PlaybackData | null>(null)
  const anchorRef = useRef(0)
  const [image, setImage] = useState<string | null>(null)
  const [lyrics, setLyrics] = useState<Lyrics | null>(null)
  const [queue, setQueue] = useState<QueueItem[] | null>(null)

  const [volume, setVolumeState] = useState(0)
  const volumeRef = useRef(0)
  const [volumeChangedAt, setVolumeChangedAt] = useState(0)
  const lastLocalVolume = useRef(0)
  const volumeSendTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ignore stale server echoes for a moment after an optimistic change
  const lockUntil = useRef(0)
  const hasImage = useRef(false)
  const imageTries = useRef({ count: 0, at: 0 })

  function setPlayerData(d: PlaybackData | null) {
    playerDataRef.current = d
    anchorRef.current = Date.now()
    setPlayerDataState(d)
  }

  useEffect(() => {
    if (ready) send('playback')
  }, [ready])

  useMessage('lyrics', data => setLyrics(data as Lyrics | null))

  useMessage('playback', (raw, action) => {
    if (action === 'image') {
      const cover = raw as string | null
      hasImage.current = !!cover
      setImage(cover ? `data:image/png;base64,${cover}` : null)
      return
    }
    if (action === 'queue') {
      setQueue(Array.isArray(raw) ? (raw as QueueItem[]) : [])
      return
    }
    if (action) return

    const next = raw as PlaybackData | null
    const prevKey = trackKey(playerDataRef.current)

    if (!next) {
      setPlayerData(null)
      return
    }

    if (Date.now() < lockUntil.current && trackKey(next) === prevKey) {
      // keep the optimistic play state but accept a fresh position
      next.isPlaying = playerDataRef.current?.isPlaying ?? next.isPlaying
    }

    setPlayerData(next)

    if (Date.now() - lastLocalVolume.current > VOLUME_LOCK_MS) {
      volumeRef.current = next.volume
      setVolumeState(next.volume)
    }

    if (trackKey(next) !== prevKey) {
      setLyrics(null)
      imageTries.current = { count: 1, at: Date.now() }
      send('playback', undefined, 'image')
      // a game has no lyrics to look up
      if (!next.game) send('lyrics')
    }
  })

  // no cover yet for this song: ask again a few times in case it was still loading
  const currentKey = trackKey(playerData)
  const canImage = !!playerData?.supportedActions.includes('image')
  useEffect(() => {
    if (image || !canImage || !currentKey) return
    const id = setInterval(() => {
      if (hasImage.current || imageTries.current.count >= COVER_TRIES) return clearInterval(id)
      imageTries.current = { count: imageTries.current.count + 1, at: Date.now() }
      send('playback', undefined, 'image')
    }, COVER_RETRY_MS)
    return () => clearInterval(id)
  }, [image, canImage, currentKey])

  useEffect(() => {
    if (!canImage || !currentKey) return
    const ids = COVER_RECHECK_MS.map(ms => setTimeout(() => send('playback', undefined, 'image'), ms))
    return () => ids.forEach(clearTimeout)
  }, [canImage, currentKey])

  // Accent colour follows the album art unless a fixed colour is configured
  useEffect(() => {
    let cancelled = false
    const fixed = config.accent !== 'album' ? hexToRgb(config.accent) : null
    if (fixed) {
      applyAccent(fixed)
      return
    }
    if (!image) {
      applyAccent(FALLBACK_ACCENT)
      return
    }
    extractAccent(image).then(rgb => {
      if (!cancelled) applyAccent(rgb ?? FALLBACK_ACCENT)
    })
    return () => {
      cancelled = true
    }
  }, [image, config.accent])

  const supports = (action: Action) => Boolean(playerDataRef.current?.supportedActions.includes(action))

  function patch(p: Partial<PlaybackData>) {
    const cur = playerDataRef.current
    if (!cur) return
    // re-anchor position so the progress bar doesn't jump
    const position = currentPosition(cur, anchorRef.current)
    setPlayerData({
      ...cur,
      ...p,
      track: {
        ...cur.track,
        ...(p.track ?? {}),
        duration: { ...cur.track.duration, current: p.track?.duration?.current ?? position }
      }
    })
  }

  function seek(positionMs: number) {
    const cur = playerDataRef.current
    if (!cur || !supports('seek')) return
    const pos = Math.max(0, Math.min(cur.track.duration.total - 500, positionMs))
    send('playback', { position: pos }, 'seek')
    patch({ track: { ...cur.track, duration: { ...cur.track.duration, current: pos } } })
  }

  function setVolume(v: number) {
    if (!supports('volume')) return
    const clamped = Math.max(0, Math.min(100, Math.round(v)))
    volumeRef.current = clamped
    setVolumeState(clamped)
    lastLocalVolume.current = Date.now()
    setVolumeChangedAt(Date.now())
    if (volumeSendTimer.current) return
    volumeSendTimer.current = setTimeout(() => {
      volumeSendTimer.current = null
      send('playback', { volume: volumeRef.current }, 'volume')
    }, VOLUME_SEND_MS)
  }

  const actions: MediaContextProps['actions'] = {
    playPause: () => {
      const cur = playerDataRef.current
      if (!cur) return
      send('playback', undefined, cur.isPlaying ? 'pause' : 'play')
      lockUntil.current = Date.now() + PLAY_LOCK_MS
      patch({ isPlaying: !cur.isPlaying })
    },
    skipForward: () => {
      if (!playerDataRef.current) return
      send('playback', undefined, 'next')
    },
    skipBackward: () => {
      if (!playerDataRef.current) return
      send('playback', undefined, 'previous')
    },
    setVolume,
    changeVolume: direction => setVolume(volumeRef.current + direction * config.volumeStep),
    shuffle: state => {
      if (!playerDataRef.current) return
      send('playback', { state }, 'shuffle')
      patch({ shuffle: state })
    },
    repeat: state => {
      if (!playerDataRef.current) return
      send('playback', { state }, 'repeat')
      patch({ repeat: state })
    },
    seek,
    seekBy: delta => seek(currentPosition(playerDataRef.current, anchorRef.current) + delta),
    toggleLike: () => {
      const cur = playerDataRef.current
      if (!cur || !supports('like')) return
      const liked = !cur.track.liked
      send('playback', { state: liked }, 'like')
      patch({ track: { ...cur.track, liked } })
    },
    requestQueue: () => {
      if (!supports('queue')) return setQueue([])
      send('playback', undefined, 'queue')
    }
  }

  return (
    <MediaContext.Provider
      value={{
        image,
        playerData,
        playerDataRef,
        anchorRef,
        lyrics,
        queue,
        volume,
        volumeChangedAt,
        supports,
        actions
      }}
    >
      {children}
    </MediaContext.Provider>
  )
}

export { MediaContext, MediaContextProvider }
