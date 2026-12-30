import { describe, expect, it, vi } from 'vitest'

const addon = vi.hoisted(() => ({
  callback: null as null | ((event: unknown) => void),
  instance: null as null | Record<string, unknown>
}))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp' } }))
vi.mock('../src/main/core/store.js', () => ({ get: () => null, getSecret: () => null }))
vi.mock('../src/main/features/windowsHelper.js', () => ({
  windowsHelper: { supported: false, call: async () => null, stop: () => undefined }
}))
vi.mock('../src/main/media/nowPlaying.js', async importOriginal => {
  const real = await importOriginal<typeof import('../src/main/media/nowPlaying')>()
  return {
    ...real,
    loadAddon: () => ({
      NowPlaying: class {
        constructor(callback: (event: unknown) => void) {
          addon.callback = callback
          addon.instance = this as unknown as Record<string, unknown>
        }
        subscribe = async () => undefined
        unsubscribe = async () => undefined
        play = vi.fn(async () => undefined)
        pause = vi.fn(async () => undefined)
      }
    })
  }
})

import { toPlayback, type NowPlayingEvent } from '../src/main/media/nowPlaying'
import {
  advanceProgress,
  needsPush,
  overlayTimeline,
  positionAt,
  readTimeline,
  type Timeline
} from '../src/main/media/timeline'
import { WindowsMediaSource } from '../src/main/media/windowsMedia'

const event = (over: Partial<NowPlayingEvent> = {}): NowPlayingEvent => ({
  trackName: 'Song',
  artist: ['Band'],
  album: 'Record',
  isPlaying: true,
  volume: 50,
  canChangeVolume: false,
  canSkip: true,
  canFastForward: true,
  trackProgress: 600_000_000, // 60 s in 100 ns units
  trackDuration: 2_000_000_000, // 200 s
  ...over
})

describe('toPlayback (addon events)', () => {
  it('converts 100 ns units to ms and maps the repeat states', () => {
    const data = toPlayback(event({ repeatState: 'track', shuffleState: true }), false)!
    expect(data.track.duration).toEqual({ current: 60000, total: 200000 })
    expect(data.repeat).toBe('one')
    expect(data.shuffle).toBe(true)
    expect(data.track.id).toBe('Song::Band')
  })

  it('returns null without a track, which is how the addon says nothing is playing', () => {
    expect(toPlayback(event({ trackName: undefined }), true)).toBeNull()
  })

  it('offers image when Windows can supply a cover, and seek only with a length', () => {
    expect(toPlayback(event(), true)!.supportedActions).toContain('image')
    expect(toPlayback(event(), false)!.supportedActions).not.toContain('image')
    expect(toPlayback(event({ trackDuration: 0 }), false)!.supportedActions).not.toContain('seek')
  })
})

describe('timeline', () => {
  const windows = {
    ok: true,
    session: true,
    title: 'song',
    status: 'Playing',
    start: 0,
    end: 180_000,
    position: 30_000,
    updated: 1000,
    now: 3000,
    rate: 1,
    app: 'chrome.exe'
  }

  it('ignores a different title or a missing session', () => {
    expect(readTimeline({ ...windows, title: 'Other' }, 'Song', 0)).toBeNull()
    expect(readTimeline({ ...windows, session: false }, 'Song', 0)).toBeNull()
  })

  it('moves a playing position forward to now, and keeps a paused one still', () => {
    const tl = readTimeline(windows, 'Song', 5000)!
    expect(tl.position).toBe(32_000)
    expect(tl.duration).toBe(180_000)
    const paused = readTimeline({ ...windows, status: 'Paused' }, 'Song', 5000)!
    expect(paused.position).toBe(30_000)
    expect(positionAt(paused, 9000)).toBe(30_000)
  })

  it('clamps the position into the track', () => {
    const tl = readTimeline({ ...windows, position: 900_000 }, 'Song', 0)!
    expect(tl.position).toBe(180_000)
  })

  it('pushes again only when the length changed or the position drifted by more than 2 s', () => {
    const last = { duration: 100_000, position: 10_000, at: 0 }
    expect(needsPush(null, 100_000, 10_000, true, 0)).toBe(true)
    expect(needsPush(last, 100_000, 10_500, false, 0)).toBe(false)
    expect(needsPush(last, 102_000, 10_000, false, 0)).toBe(true)
    // playing: 5 s on, the prediction is 15 s, so 12 s is off by 3 s
    expect(needsPush(last, 100_000, 12_000, true, 5000)).toBe(true)
  })

  it('applies the timeline only to the same track and only when it is fresh', () => {
    const tl: Timeline = { title: 'Song', app: null, duration: 180_000, position: 20_000, playing: true, at: 1000 }
    const data = toPlayback(event(), false)!
    const applied = overlayTimeline(data, tl, 1500)
    expect(applied.track.duration.total).toBe(180_000)
    expect(applied.track.duration.current).toBe(20_500)
    expect(overlayTimeline(data, tl, 10_000)).toBe(data)
    expect(overlayTimeline(data, { ...tl, title: 'Other' }, 1500)).toBe(data)
  })

  it('advances progress with the playback rate and never past the length', () => {
    expect(advanceProgress(10_000, 60_000, 1000, 2)).toBe(12_000)
    expect(advanceProgress(59_000, 60_000, 5000, 1)).toBe(60_000)
  })
})

describe('WindowsMediaSource', () => {
  it('reports the track and follows pauses and the end of playback', async () => {
    const source = new WindowsMediaSource()
    const seen: unknown[] = []
    source.on('playback', d => seen.push(d))
    await source.start()

    addon.callback!(event())
    expect((await source.current())!.track.name).toBe('Song')
    expect(seen.at(-1)).toMatchObject({ isPlaying: true })

    // merely paused: the song stays
    addon.callback!(event({ isPlaying: false }))
    const paused = await source.current()
    expect(paused?.track.name).toBe('Song')
    expect(paused?.isPlaying).toBe(false)

    // Windows has nothing playing any more: nothing is current
    addon.callback!({ isPlaying: false, volume: 0, canChangeVolume: false, canSkip: false, canFastForward: false })
    // a short gap between two songs must not blank the screen
    expect(await source.current()).not.toBeNull()
    await new Promise(r => setTimeout(r, 2700))
    expect(await source.current()).toBeNull()
    expect(seen.at(-1)).toBeNull()
    await source.stop()
  })

  it('sends play to the addon and refuses shuffle without VLC', async () => {
    const source = new WindowsMediaSource()
    await source.start()
    await source.command({ do: 'play' })
    expect(addon.instance!.play).toHaveBeenCalled()
    await expect(source.command({ do: 'shuffle', on: true })).rejects.toThrow('Not implemented')
    await source.stop()
  })
})
