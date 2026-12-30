import { EventEmitter } from 'events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  live: 0,
  maxLive: 0,
  made: [] as Array<{ name: string; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }>,
  online: true,
  failStart: null as string | null
}))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp' } }))
vi.mock('../src/main/core/net.js', () => ({ online: async () => state.online }))

function makeSource(name: string, needsInternet: boolean) {
  class Fake extends EventEmitter {
    name = name
    needsInternet = needsInternet
    start = vi.fn(async () => {
      if (state.failStart && name === 'native') throw new Error(state.failStart)
      state.live++
      state.maxLive = Math.max(state.maxLive, state.live)
    })
    stop = vi.fn(async () => {
      state.live--
    })
    current = vi.fn(async () => null)
    command = vi.fn(async () => undefined)
    image = vi.fn(async () => null)
    queue = vi.fn(async () => [])
  }
  const source = new Fake()
  state.made.push(source as never)
  return source
}

vi.mock('../src/main/media/windowsMedia.js', () => ({
  WindowsMediaSource: class {
    constructor() {
      return makeSource('native', false) as never
    }
  }
}))
vi.mock('../src/main/media/spotify.js', () => ({
  SpotifySource: class {
    constructor() {
      return makeSource('spotify', true) as never
    }
  }
}))

import { media, parseSource } from '../src/main/media/manager'
import { gameWatcher } from '../src/main/features/game'

beforeEach(() => {
  state.live = 0
  state.maxLive = 0
  state.made = []
  state.online = true
  state.failStart = null
})

afterEach(async () => {
  vi.useRealTimers()
  await media.stop()
})

describe('parseSource', () => {
  it('accepts the three sources and treats anything else as none', () => {
    expect(parseSource('native')).toBe('native')
    expect(parseSource('spotify')).toBe('spotify')
    expect(parseSource('none')).toBe('none')
    expect(parseSource(undefined)).toBe('none')
    expect(parseSource('vlc')).toBe('none')
  })
})

describe('media manager', () => {
  it('opens one source and replaces it when another is chosen', async () => {
    await media.use('native')
    await media.use('spotify')
    expect(state.made).toHaveLength(2)
    expect(state.made[0].stop).toHaveBeenCalled()
    expect(state.made[1].stop).not.toHaveBeenCalled()
    expect(state.live).toBe(1)
  })

  it('never has two sources running, even when switches overlap', async () => {
    await Promise.all([media.use('native'), media.use('spotify'), media.use('native')])
    expect(state.maxLive).toBe(1)
    expect(state.live).toBe(1)
  })

  it('reopens a closed source after 5 s', async () => {
    vi.useFakeTimers()
    await media.use('native')
    state.made[0].emit('close')
    await vi.advanceTimersByTimeAsync(4900)
    expect(state.made).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(200)
    await vi.runOnlyPendingTimersAsync()
    expect(state.made).toHaveLength(2)
  })

  it('waits for the connection before reopening a source that needs it', async () => {
    vi.useFakeTimers()
    state.online = false
    await media.use('spotify')
    state.made[0].emit('close')
    await vi.advanceTimersByTimeAsync(5000)
    expect(state.made).toHaveLength(1)

    state.online = true
    await vi.advanceTimersByTimeAsync(5000)
    await vi.runOnlyPendingTimersAsync()
    expect(state.made).toHaveLength(2)
  })

  it('stop cancels a pending reopen', async () => {
    vi.useFakeTimers()
    await media.use('native')
    state.made[0].emit('close')
    await media.stop()
    await vi.advanceTimersByTimeAsync(10000)
    expect(state.made).toHaveLength(1)
  })

  it('sends commands only to the open source', async () => {
    await media.command({ do: 'play' })
    expect(state.made).toHaveLength(0)
    await media.use('native')
    await media.command({ do: 'play' })
    expect(state.made[0].command).toHaveBeenCalledWith({ do: 'play' })
  })

  it('forwards playback events from the open source only', async () => {
    const seen: unknown[] = []
    media.on('playback', d => seen.push(d))
    await media.use('native')
    state.made[0].emit('playback', { isPlaying: true })
    await media.use('spotify')
    state.made[0].emit('playback', { isPlaying: false })
    state.made[1].emit('playback', { isPlaying: true })
    expect(seen).toEqual([{ isPlaying: true }, { isPlaying: true }])
  })
})

describe('game mode', () => {
  const song = { isPlaying: true, volume: 30, track: { name: 'Song' }, supportedActions: ['volume'] }

  afterEach(() => {
    ;(gameWatcher as unknown as { currentGame: unknown }).currentGame = null
  })

  it('shows the running game instead of the music, and the music again afterwards', async () => {
    const seen: ({ game?: boolean; track?: { name: string } } | null)[] = []
    const listen = (d: never) => seen.push(d)
    media.on('playback', listen)
    await media.use('native')
    ;(gameWatcher as unknown as { currentGame: unknown }).currentGame = { key: 'steam:1', name: 'Hades', source: 'steam' }
    state.made[0].emit('playback', song)
    expect(seen.at(-1)).toMatchObject({ game: true, volume: 30, track: { name: 'Hades', artists: [] }, supportedActions: ['image', 'volume'] })
    expect(await media.current()).toMatchObject({ game: true })
    ;(gameWatcher as unknown as { currentGame: unknown }).currentGame = null
    state.made[0].emit('playback', song)
    expect(seen.at(-1)).toMatchObject({ track: { name: 'Song' } })
    media.off('playback', listen)
  })
})
