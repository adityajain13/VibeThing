import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const http = vi.hoisted(() => ({ request: vi.fn(), get: vi.fn() }))
const auth = vi.hoisted(() => ({ accessToken: vi.fn(async () => 'token-1') }))

vi.mock('axios', () => ({ default: http }))
vi.mock('../src/main/media/spotifyAuth.js', () => auth)
vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp' } }))

import { pickCover, smallestImage, SpotifySource, toPlayback, type SpotifyPlayer } from '../src/main/media/spotify'

const player = (over: Partial<SpotifyPlayer> = {}): SpotifyPlayer => ({
  is_playing: true,
  progress_ms: 61000,
  shuffle_state: false,
  repeat_state: 'off',
  device: { volume_percent: 40, supports_volume: true },
  item: {
    type: 'track',
    uri: 'spotify:track:abc',
    name: 'Song',
    duration_ms: 200000,
    artists: [{ name: 'Band' }, { name: 'Guest' }],
    album: {
      name: 'Record',
      images: [
        { url: 'https://img/64', width: 64 },
        { url: 'https://img/300', width: 300 },
        { url: 'https://img/640', width: 640 }
      ]
    }
  },
  ...over
})

describe('toPlayback', () => {
  it('maps a track and lists the actions it can take', () => {
    const data = toPlayback(player(), true)!
    expect(data.isPlaying).toBe(true)
    expect(data.volume).toBe(40)
    expect(data.track).toEqual({
      id: 'spotify:track:abc',
      liked: true,
      name: 'Song',
      artists: ['Band', 'Guest'],
      album: 'Record',
      duration: { current: 61000, total: 200000 }
    })
    expect(data.supportedActions).toEqual(
      expect.arrayContaining(['play', 'pause', 'next', 'previous', 'image', 'seek', 'queue', 'repeat', 'shuffle', 'volume', 'like'])
    )
  })

  it('leaves out like when it is not known, and volume when the device cannot change it', () => {
    const data = toPlayback(player({ device: { volume_percent: 10, supports_volume: false } }), null)!
    expect(data.supportedActions).not.toContain('like')
    expect(data.supportedActions).not.toContain('volume')
    expect(data.track.liked).toBeUndefined()
  })

  it('offers no repeat or shuffle for episodes, and names the show', () => {
    const data = toPlayback(
      player({ item: { type: 'episode', uri: 'spotify:episode:e', name: 'Ep', duration_ms: 1000, show: { name: 'Show' } } }),
      false
    )!
    expect(data.supportedActions).not.toContain('repeat')
    expect(data.supportedActions).not.toContain('shuffle')
    expect(data.track.artists).toEqual(['Show'])
    expect(data.track.album).toBe('Show')
  })

  it('returns null when nothing is playing', () => {
    expect(toPlayback({ is_playing: false, item: null })).toBeNull()
  })

  it('maps Spotify repeat modes onto the app ones', () => {
    expect(toPlayback(player({ repeat_state: 'context' }))!.repeat).toBe('on')
    expect(toPlayback(player({ repeat_state: 'track' }))!.repeat).toBe('one')
  })
})

describe('cover choice', () => {
  const images = [
    { url: 'a', width: 64 },
    { url: 'b', width: 300 },
    { url: 'c', width: 640 }
  ]
  it('takes the smallest image at least 300 px wide', () => {
    expect(pickCover(images)).toBe('b')
  })
  it('falls back to the biggest when none is wide enough', () => {
    expect(pickCover([{ url: 'x', width: 64 }, { url: 'y', width: 128 }])).toBe('y')
  })
  it('is null without images', () => {
    expect(pickCover([])).toBeNull()
    expect(pickCover(undefined)).toBeNull()
    expect(smallestImage(images)).toBe('a')
  })
})

describe('SpotifySource', () => {
  beforeEach(() => {
    http.request.mockReset()
    http.get.mockReset()
    auth.accessToken.mockClear()
  })
  afterEach(async () => {
    vi.useRealTimers()
  })

  it('reads the player once and reports it, with episodes included in the request', async () => {
    http.request.mockImplementation(async ({ url, method }: { url: string; method: string }) => {
      if (url.endsWith('/me/library/contains')) return { status: 200, data: [true] }
      if (method === 'GET' && url.endsWith('/me/player')) return { status: 200, data: player() }
      return { status: 204, data: '' }
    })
    const source = new SpotifySource()
    const seen: unknown[] = []
    source.on('playback', d => seen.push(d))

    await source.start()
    expect(seen).toHaveLength(1)
    expect((seen[0] as { track: { name: string } }).track.name).toBe('Song')
    const playerCall = http.request.mock.calls.find(([c]) => c.url.endsWith('/me/player'))![0]
    expect(playerCall.params).toEqual({ additional_types: 'episode' })
    expect(playerCall.headers.Authorization).toBe('Bearer token-1')

    const now = await source.current()
    expect(now?.track.name).toBe('Song')
    await source.stop()
  })

  it('sends commands to the right endpoints', async () => {
    http.request.mockResolvedValue({ status: 204, data: '' })
    const source = new SpotifySource()
    await source.command({ do: 'play' })
    await source.command({ do: 'next' })
    await source.command({ do: 'volume', value: 150 })
    await source.command({ do: 'repeat', mode: 'one' })
    const calls = http.request.mock.calls.map(([c]) => [c.method, c.url.replace('https://api.spotify.com/v1', ''), c.params])
    expect(calls).toEqual([
      ['PUT', '/me/player/play', undefined],
      ['POST', '/me/player/next', undefined],
      ['PUT', '/me/player/volume', { volume_percent: 100 }],
      ['PUT', '/me/player/repeat', { state: 'track' }]
    ])
    await source.stop()
  })

  it('retries once with a fresh token after a 401', async () => {
    http.request
      .mockResolvedValueOnce({ status: 401, data: {} })
      .mockResolvedValueOnce({ status: 204, data: '' })
    const source = new SpotifySource()
    await source.command({ do: 'pause' })
    expect(auth.accessToken).toHaveBeenCalledWith(true)
    expect(http.request).toHaveBeenCalledTimes(2)
    await source.stop()
  })

  it('asks for a close after five failures in a row', async () => {
    vi.useFakeTimers()
    http.request.mockRejectedValue(new Error('offline'))
    const source = new SpotifySource()
    const closed = vi.fn()
    source.on('close', closed)

    await source.start()
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(10000)
    expect(closed).toHaveBeenCalledTimes(1)
    await source.stop()
  })
})
