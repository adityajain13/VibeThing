import { EventEmitter } from 'events'
import axios, { type AxiosResponse } from 'axios'

import { log, LogLevel } from '../core/log.js'
import { accessToken } from './spotifyAuth.js'
import { advanceProgress, needsPush } from './timeline.js'
import type { MediaCommand, MediaSource } from './source.js'
import type { Action, PlaybackData, QueueItem, RepeatMode } from './types.js'

/**
 * Spotify's Web API only (no web player, no cookies). Playback is polled, and
 * a push goes out only when the CarThing would otherwise show something wrong.
 */

const API = 'https://api.spotify.com/v1'
const SCOPE = 'Spotify'
const COVER_MIN_PX = 300
const QUEUE_LIMIT = 20
const THUMB_CACHE_MAX = 200
const FAILURES_BEFORE_CLOSE = 5
const SIGNED_OUT = 'spotify_signed_out'

const POLL_PLAYING_MS = 3000
const POLL_PAUSED_MS = 10000
const POLL_IDLE_MS = 20000
const POLL_AFTER_COMMAND_MS = 500
const POLL_AFTER_ERROR_MS = 10000
const NEAR_END_MS = 3000

export interface SpotifyImage {
  url: string
  width?: number | null
  height?: number | null
}

export interface SpotifyItem {
  type?: string
  uri?: string
  name?: string
  duration_ms?: number
  artists?: { name: string }[]
  album?: { name?: string; images?: SpotifyImage[] }
  show?: { name?: string; images?: SpotifyImage[] }
  images?: SpotifyImage[]
}

export interface SpotifyPlayer {
  is_playing: boolean
  progress_ms?: number | null
  shuffle_state?: boolean
  repeat_state?: 'off' | 'context' | 'track'
  device?: { volume_percent?: number | null; supports_volume?: boolean } | null
  item?: SpotifyItem | null
}

const itemImages = (item: SpotifyItem) => item.album?.images ?? item.images ?? item.show?.images

/** The smallest image at least `minPx` wide, else the biggest one */
export function pickCover(images: SpotifyImage[] | undefined, minPx = COVER_MIN_PX): string | null {
  if (!images?.length) return null
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  const fit = sorted.find(i => (i.width ?? 0) >= minPx)
  return (fit ?? sorted[sorted.length - 1]).url
}

/** The smallest image, for queue thumbnails */
export function smallestImage(images: SpotifyImage[] | undefined): string | null {
  if (!images?.length) return null
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return sorted[0].url
}

const REPEAT: Record<string, RepeatMode> = { off: 'off', context: 'on', track: 'one' }

/**
 * Spotify's player state as app data. `liked` is null when it is not known
 * (the library check was refused), which hides the like button.
 */
export function toPlayback(json: SpotifyPlayer, liked: boolean | null = null): PlaybackData {
  const item = json.item
  if (!item) return null
  const isTrack = (item.type ?? 'track') === 'track'

  const supportedActions: Action[] = ['play', 'pause', 'next', 'previous', 'image', 'seek', 'queue']
  if (isTrack) supportedActions.push('repeat', 'shuffle')
  if (json.device?.supports_volume) supportedActions.push('volume')
  if (liked !== null) supportedActions.push('like')

  return {
    isPlaying: json.is_playing,
    volume: json.device?.volume_percent ?? 0,
    shuffle: json.shuffle_state ?? false,
    repeat: REPEAT[json.repeat_state ?? 'off'] ?? 'off',
    track: {
      id: item.uri,
      liked: liked ?? undefined,
      name: item.name ?? '',
      artists: isTrack ? (item.artists ?? []).map(a => a.name) : artistsOfShow(item),
      album: isTrack ? (item.album?.name ?? '') : (item.show?.name ?? ''),
      duration: {
        current: json.progress_ms ?? 0,
        total: item.duration_ms ?? 0
      }
    },
    supportedActions
  }
}

const artistsOfShow = (item: SpotifyItem) => (item.show?.name ? [item.show.name] : [])

interface Snapshot {
  data: PlaybackData
  at: number
  uri: string | null
  liked: boolean | null
  cover: string | null
}

interface Emitted {
  data: PlaybackData
  at: number
  duration: number
  position: number
}

/** What a listener would notice: anything except the position */
const signature = (d: NonNullable<PlaybackData>) =>
  [
    d.track.id,
    d.track.name,
    d.track.artists.join(','),
    d.isPlaying,
    d.volume,
    d.shuffle,
    d.repeat,
    d.track.liked,
    d.track.duration.total,
    d.supportedActions.join(',')
  ].join('|')

/** One request to the Web API. A 401 gets one retry with a fresh token. */
async function call(
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  path: string,
  params?: Record<string, string | number | boolean>
): Promise<AxiosResponse> {
  const send = (token: string) =>
    axios.request({
      method,
      url: `${API}${path}`,
      params,
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
      validateStatus: () => true
    })
  let res = await send(await accessToken())
  if (res.status === 401) res = await send(await accessToken(true))
  return res
}

export class SpotifySource extends EventEmitter implements MediaSource {
  name = 'spotify'
  needsInternet = true

  private running = false
  private timer: NodeJS.Timeout | null = null
  private polling: Promise<void> | null = null
  private snapshot: Snapshot | null = null
  private emitted: Emitted | null = null
  private failures = 0
  private pausedUntil = 0
  private likeAllowed = true
  private readonly warned = new Set<string>()
  private coverCache: { url: string; buf: Buffer } | null = null
  private readonly thumbs = new Map<string, string>()

  async start(): Promise<void> {
    // throws 'spotify_signed_out' when there is nothing to sign in with
    await accessToken()
    this.running = true
    await this.poll()
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.snapshot = null
    this.emitted = null
  }

  async current(): Promise<PlaybackData> {
    if (!this.snapshot) await this.poll()
    const snap = this.snapshot
    if (!snap?.data) return null
    const data = structuredClone(snap.data)
    if (data.isPlaying) {
      const t = data.track.duration
      t.current = advanceProgress(t.current, t.total, Date.now() - snap.at, 1)
    }
    return data
  }

  async command(c: MediaCommand): Promise<void> {
    const actions = this.snapshot?.data?.supportedActions ?? []
    if ((c.do === 'shuffle' || c.do === 'repeat') && this.snapshot?.data && !actions.includes(c.do)) {
      throw new Error(`${c.do} is only available for music`)
    }
    switch (c.do) {
      case 'play':
        await this.act('PUT', '/me/player/play')
        break
      case 'pause':
        await this.act('PUT', '/me/player/pause')
        break
      case 'next':
        await this.act('POST', '/me/player/next')
        break
      case 'previous':
        await this.act('POST', '/me/player/previous')
        break
      case 'volume':
        await this.act('PUT', '/me/player/volume', { volume_percent: Math.min(100, Math.max(0, Math.round(c.value))) })
        break
      case 'seek':
        await this.act('PUT', '/me/player/seek', { position_ms: Math.max(0, Math.round(c.ms)) })
        break
      case 'shuffle':
        await this.act('PUT', '/me/player/shuffle', { state: c.on })
        break
      case 'repeat':
        await this.act('PUT', '/me/player/repeat', { state: c.mode === 'on' ? 'context' : c.mode === 'one' ? 'track' : 'off' })
        break
      case 'like':
        await this.setLiked(c.on)
        break
    }
    this.schedule(POLL_AFTER_COMMAND_MS)
  }

  async image(): Promise<Buffer | null> {
    const url = this.snapshot?.cover
    if (!url) return null
    if (this.coverCache?.url !== url) {
      const res = await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer', timeout: 5000 })
      this.coverCache = { url, buf: Buffer.from(res.data) }
    }
    return this.coverCache.buf
  }

  async queue(): Promise<QueueItem[]> {
    try {
      const res = await call('GET', '/me/player/queue')
      if (res.status !== 200) return []
      const items = ((res.data as { queue?: SpotifyItem[] }).queue ?? []).slice(0, QUEUE_LIMIT)
      return await Promise.all(
        items.map(async item => {
          const isTrack = (item.type ?? 'track') === 'track'
          const thumb = await this.thumbnail(smallestImage(itemImages(item)))
          return {
            name: item.name ?? '',
            artists: isTrack ? (item.artists ?? []).map(a => a.name) : artistsOfShow(item),
            ...(thumb ? { image: thumb } : {})
          }
        })
      )
    } catch (err) {
      log(`Couldn't load the queue: ${err}`, SCOPE, LogLevel.WARN)
      return []
    }
  }

  private async act(method: 'PUT' | 'POST', path: string, params?: Record<string, string | number | boolean>) {
    const res = await call(method, path, params)
    if (res.status === 429) return this.rateLimited(res)
    if (res.status === 403) {
      const reason = (res.data as { error?: { reason?: string } } | undefined)?.error?.reason
      this.note(`command:${reason ?? 'forbidden'}`, reason === 'PREMIUM_REQUIRED' ? 'Spotify needs Premium for this control' : 'Spotify does not allow that right now')
      return
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`Spotify returned ${res.status} for ${path}`)
  }

  private async setLiked(on: boolean) {
    const uri = this.snapshot?.uri
    if (!uri || !this.likeAllowed) return
    const res = await call(on ? 'PUT' : 'DELETE', '/me/library', { uris: uri })
    if (res.status === 401 || res.status === 403) {
      this.likeAllowed = false
      this.note('like', 'Spotify does not allow liking from VibeThing, so the like button is hidden')
      return
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`Spotify returned ${res.status} for the library`)
    if (this.snapshot) {
      this.snapshot.liked = on
      if (this.snapshot.data) this.snapshot.data.track.liked = on
    }
  }

  private poll(): Promise<void> {
    if (!this.polling) this.polling = this.doPoll().finally(() => (this.polling = null))
    return this.polling
  }

  private async doPoll(): Promise<void> {
    if (!this.running) return
    try {
      const res = await call('GET', '/me/player', { additional_types: 'episode' })
      if (res.status === 429) return this.rateLimited(res)
      if (res.status !== 200 && res.status !== 204) throw new Error(`Spotify returned ${res.status}`)
      this.failures = 0
      const snap = res.status === 200 ? await this.build(res.data as SpotifyPlayer) : this.empty()
      this.snapshot = snap
      this.publish(snap)
      this.schedule(this.nextDelay(snap.data))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message === SIGNED_OUT) {
        this.running = false
        this.emit('close')
        return
      }
      this.failures++
      log(`Spotify poll failed (${this.failures} in a row): ${message}`, SCOPE, LogLevel.WARN)
      if (this.failures >= FAILURES_BEFORE_CLOSE) {
        await this.stop()
        this.emit('close')
        return
      }
      this.schedule(POLL_AFTER_ERROR_MS)
    }
  }

  private empty(): Snapshot {
    return { data: null, at: Date.now(), uri: null, liked: null, cover: null }
  }

  private async build(json: SpotifyPlayer): Promise<Snapshot> {
    const uri = json.item?.uri ?? null
    // the library is asked once per track, not once per poll
    const liked = uri !== null && uri === this.snapshot?.uri ? this.snapshot.liked : await this.likedFor(uri)
    return {
      data: toPlayback(json, liked),
      at: Date.now(),
      uri,
      liked,
      cover: json.item ? pickCover(itemImages(json.item)) : null
    }
  }

  private async likedFor(uri: string | null): Promise<boolean | null> {
    if (!uri || !this.likeAllowed) return null
    try {
      const res = await call('GET', '/me/library/contains', { uris: uri })
      if (res.status === 401 || res.status === 403) {
        this.likeAllowed = false
        this.note('like', 'Spotify does not allow liking from VibeThing, so the like button is hidden')
        return null
      }
      if (res.status !== 200 || !Array.isArray(res.data)) return null
      return res.data[0] === true
    } catch {
      return null
    }
  }

  private publish(snap: Snapshot) {
    const now = Date.now()
    const prev = this.emitted
    const data = snap.data
    if (!data) {
      if (prev?.data) {
        this.emitted = { data: null, at: now, duration: 0, position: 0 }
        this.emit('playback', null)
      }
      return
    }
    const position = data.track.duration.current
    const duration = data.track.duration.total
    const moved = needsPush(prev?.data ? prev : null, duration, position, data.isPlaying, now)
    const changed = !prev?.data || signature(prev.data) !== signature(data) || moved
    if (!changed) return
    this.emitted = { data, at: now, duration, position }
    this.emit('playback', data)
  }

  private nextDelay(data: PlaybackData): number {
    const wait = Math.max(0, this.pausedUntil - Date.now())
    if (!data) return Math.max(POLL_IDLE_MS, wait)
    if (!data.isPlaying) return Math.max(POLL_PAUSED_MS, wait)
    const left = data.track.duration.total - data.track.duration.current
    // just before the end, look again right after it
    if (data.track.duration.total > 0 && left > 0 && left < NEAR_END_MS) return Math.max(POLL_AFTER_COMMAND_MS, Math.max(wait, left + POLL_AFTER_COMMAND_MS))
    return Math.max(POLL_PLAYING_MS, wait)
  }

  private rateLimited(res: AxiosResponse) {
    const seconds = Number(res.headers?.['retry-after']) || 10
    this.pausedUntil = Date.now() + seconds * 1000
    log(`Spotify asked to wait ${seconds} s`, SCOPE, LogLevel.WARN)
    this.schedule(seconds * 1000)
  }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!this.running) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.poll()
    }, ms)
  }

  private async thumbnail(url: string | null): Promise<string | null> {
    if (!url) return null
    const known = this.thumbs.get(url)
    if (known) return known
    try {
      const res = await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer', timeout: 5000 })
      const type = String(res.headers['content-type'] ?? 'image/jpeg')
      const data = `data:${type};base64,${Buffer.from(res.data).toString('base64')}`
      if (this.thumbs.size >= THUMB_CACHE_MAX) this.thumbs.delete(this.thumbs.keys().next().value as string)
      this.thumbs.set(url, data)
      return data
    } catch {
      return null
    }
  }

  private note(key: string, message: string) {
    if (this.warned.has(key)) return
    this.warned.add(key)
    log(message, SCOPE, LogLevel.WARN)
  }
}
