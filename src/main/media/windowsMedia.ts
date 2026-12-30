import { EventEmitter } from 'events'
import axios from 'axios'

import { log, LogLevel } from '../core/log.js'
import { windowsHelper } from '../features/windowsHelper.js'
import { StaleCoverGuard } from './staleCover.js'
import { VlcSession, type VlcChange } from './vlcSession.js'
import { loadAddon, toPlayback, type NowPlayingEvent, type NowPlayingInstance } from './nowPlaying.js'
import {
  advanceProgress,
  needsPush,
  overlayTimeline,
  readTimeline,
  sameTrack,
  type Timeline,
  type WindowsTimeline
} from './timeline.js'
import type { MediaCommand, MediaSource } from './source.js'
import type { PlaybackData, QueueItem } from './types.js'

const SCOPE = 'Native'
/** Between two songs there can be a moment with none; only a lasting gap means nothing plays */
const GONE_AFTER_MS = 2500

/** VLC's icon from the installed vlc.exe, kept once it has been found */
let vlcIconCache: Buffer | null = null
let vlcIconMissAt = 0
async function vlcLogo(): Promise<Buffer | null> {
  if (vlcIconCache) return vlcIconCache
  if (!windowsHelper.supported || Date.now() - vlcIconMissAt < 60000) return null
  const res = await windowsHelper.call<{ ok: boolean; icon?: string | null }>('vlcicon')
  if (!res?.ok || !res.icon) {
    vlcIconMissAt = Date.now()
    return null
  }
  vlcIconCache = Buffer.from(res.icon, 'base64')
  return vlcIconCache
}

/**
 * Whatever Windows' media controls show, through the NowPlaying addon. Windows'
 * own timeline corrects the length and position, and VLC takes over the card
 * while it plays.
 */
export class WindowsMediaSource extends EventEmitter implements MediaSource {
  name = 'native'
  needsInternet = false

  private instance: NowPlayingInstance | null = null
  private event: NowPlayingEvent | null = null
  private receivedAt = 0
  private gone: NodeJS.Timeout | null = null
  private timeline: Timeline | null = null
  private lastSent: { duration: number; position: number; at: number } | null = null
  private timers: NodeJS.Timeout[] = []
  private readonly vlc: VlcSession
  private sourceApp: string | null = null
  private readonly coverGuard = new StaleCoverGuard()
  private loggedFor = ''
  private timelineErrors = 0
  private timelineSkips = 0

  constructor() {
    super()
    this.vlc = new VlcSession(() => ({ playing: !!this.event?.isPlaying, hasNative: !!this.event }))
  }

  async start(): Promise<void> {
    this.every(() => this.pollVlc(), 1000)
    const addon = loadAddon()
    if (!addon) return
    try {
      this.instance = new addon.NowPlaying(event => this.onEvent(event))
      await this.instance.subscribe()
    } catch (err) {
      this.instance = null
      this.clearTimers()
      throw err
    }
    if (windowsHelper.supported) this.every(() => this.pollTimeline(), 1000)
  }

  async stop(): Promise<void> {
    this.clearTimers()
    this.vlc.forget()
    this.event = null
    this.timeline = null
    this.lastSent = null
    const instance = this.instance
    this.instance = null
    await instance?.unsubscribe().catch(() => undefined)
  }

  async current(): Promise<PlaybackData> {
    if (this.vlc.active) return this.vlc.data()
    if (!this.event) return null
    const data = toPlayback(this.event, windowsHelper.supported)
    if (!data) return null
    if (data.isPlaying) {
      data.track.duration.current = advanceProgress(
        data.track.duration.current,
        data.track.duration.total,
        Date.now() - this.receivedAt,
        this.event.playbackRate ?? 1
      )
    }
    return this.applyTimeline(data)
  }

  async command(c: MediaCommand): Promise<void> {
    // Windows' own controls have no like button, so a like does nothing here
    if (c.do === 'like') return
    if (this.vlc.active) return this.commandVlc(c)
    // the addon cannot shuffle or repeat; only VLC can
    if (c.do === 'shuffle' || c.do === 'repeat') throw new Error('Not implemented')
    const instance = this.instance
    if (!instance) return
    switch (c.do) {
      case 'play':
        return instance.play()
      case 'pause':
        return instance.pause()
      case 'next':
        return instance.nextTrack()
      case 'previous':
        return instance.previousTrack()
      case 'volume':
        return instance.setVolume(c.value)
      case 'seek':
        return instance.seekTo(c.ms)
    }
  }

  async image(): Promise<Buffer | null> {
    if (this.vlc.active) return (await this.vlc.art()) ?? (await vlcLogo())
    const image =
      (await this.windowsImage().catch(() => null)) ??
      (await this.addonImage().catch(err => {
        log(`Couldn't load cover: ${err}`, SCOPE, LogLevel.WARN)
        return null
      }))
    const cover = this.coverGuard.filter(image, this.event?.trackName ?? '', this.sourceApp)
    if (cover) return cover
    // a local file in VLC has no cover: show VLC's own icon instead (not a cover, so not checked for staleness)
    if (/vlc/i.test(this.sourceApp ?? '')) return vlcLogo()
    return null
  }

  async queue(): Promise<QueueItem[]> {
    return []
  }

  private async commandVlc(c: MediaCommand): Promise<void> {
    switch (c.do) {
      case 'play':
        return this.sendVlc('pl_forceresume')
      case 'pause':
        return this.sendVlc('pl_forcepause')
      case 'next':
        return this.sendVlc('pl_next')
      case 'previous':
        return this.sendVlc('pl_previous')
      case 'volume':
        return this.sendVlc('volume', Math.round((c.value / 100) * 256))
      case 'seek':
        return this.sendVlc('seek', Math.max(0, Math.round(c.ms / 1000)))
      case 'shuffle': {
        const s = this.vlc.current()
        if (!s) throw new Error('Not implemented')
        if (!!s.random !== c.on) await this.sendVlc('pl_random')
        return
      }
      case 'repeat': {
        // VLC has two toggles: loop (all) and repeat (one)
        const s = this.vlc.current()
        if (!s) throw new Error('Not implemented')
        if (!!s.loop !== (c.mode === 'on')) await this.sendVlc('pl_loop')
        if (!!s.repeat !== (c.mode === 'one')) await this.sendVlc('pl_repeat')
        return
      }
      default:
        return
    }
  }

  private async sendVlc(name: string, val?: string | number): Promise<void> {
    this.announce(await this.vlc.command(name, val))
  }

  private onEvent(event: NowPlayingEvent) {
    if (!event.trackName) {
      // the addon sends an event without a track when Windows has nothing playing any more
      if (!this.event || this.gone) return
      this.gone = setTimeout(() => {
        this.gone = null
        this.event = null
        this.timeline = null
        if (!this.vlc.active) this.emit('playback', null)
      }, GONE_AFTER_MS)
      return
    }
    this.cancelGone()
    if (this.event && !sameTrack(this.event.trackName, event.trackName)) this.timeline = null
    this.event = event
    this.receivedAt = Date.now()
    // VLC is showing; Windows updates would make the card flicker
    if (this.vlc.active) return
    const data = toPlayback(event, windowsHelper.supported)
    if (data) this.emit('playback', this.applyTimeline(data))
  }

  private applyTimeline(data: NonNullable<PlaybackData>): NonNullable<PlaybackData> {
    const now = Date.now()
    const out = overlayTimeline(data, this.timeline, now)
    if (out !== data) this.lastSent = { duration: out.track.duration.total, position: out.track.duration.current, at: now }
    return out
  }

  private async pollVlc() {
    this.announce(await this.vlc.poll())
  }

  private announce(change: VlcChange | null) {
    if (!change) return
    if (change === 'stopped') void this.current().then(data => this.emit('playback', data))
    else this.emit('playback', this.vlc.data())
  }

  private async pollTimeline() {
    const cur = this.event
    // VLC owns the card, or nothing is playing: no need to ask Windows every second
    if (!cur || this.vlc.active) return
    if (!cur.isPlaying && this.timeline && this.timelineSkips++ % 5 !== 0) return
    const t = await windowsHelper.call<WindowsTimeline>('timeline')
    if (!t || !t.ok) {
      if (t?.error && this.timelineErrors++ < 3) log(`Windows timeline unavailable: ${t.error}`, SCOPE, LogLevel.WARN)
      return
    }
    const now = Date.now()
    const tl = readTimeline(t, cur.trackName ?? '', now)
    this.timeline = tl
    if (!tl) return

    if (this.loggedFor !== cur.trackName) {
      this.loggedFor = cur.trackName ?? ''
      this.sourceApp = t.app ?? null
      log(
        `Timeline for "${cur.trackName}" (${t.app}): Windows ${Math.round(tl.position / 1000)}s / ${Math.round(tl.duration / 1000)}s, ` +
          `addon ${Math.round((cur.trackProgress ?? 0) / 10000 / 1000)}s / ${Math.round((cur.trackDuration ?? 0) / 10000 / 1000)}s; ` +
          `cover from addon ${cur.thumbnail ? 'yes' : 'no'}, from Windows ${t.thumb ? 'yes' : 'no'}`,
        SCOPE
      )
    }

    if (needsPush(this.lastSent, tl.duration, tl.position, tl.playing, now)) {
      const data = await this.current()
      if (data) this.emit('playback', data)
    }
  }

  private async windowsImage(): Promise<Buffer | null> {
    const cur = this.event
    if (!cur || !windowsHelper.supported) return null
    const t = await windowsHelper.call<{ ok: boolean; title?: string; data?: string | null; error?: string }>('thumbnail')
    if (!t?.ok) {
      if (t?.error) log(`Windows cover unavailable: ${t.error}`, SCOPE, LogLevel.WARN)
      return null
    }
    // only use it if Windows is showing the same thing as the addon
    if (!t.data || !sameTrack(t.title, cur.trackName)) return null
    return Buffer.from(t.data, 'base64')
  }

  private async addonImage(): Promise<Buffer | null> {
    const thumb = this.event?.thumbnail
    if (!thumb) return null
    if (thumb.startsWith('data:image')) return Buffer.from(thumb.replace(/^data:image\/\w+;base64,/, ''), 'base64')
    if (thumb.startsWith('https://') || thumb.startsWith('http://')) {
      const res = await axios.get<ArrayBuffer>(thumb, { responseType: 'arraybuffer', timeout: 5000 })
      return Buffer.from(res.data)
    }
    return null
  }

  private every(job: () => Promise<void>, ms: number) {
    this.timers.push(
      setInterval(() => {
        job().catch(err => log(`${SCOPE} poll failed: ${err}`, SCOPE, LogLevel.WARN))
      }, ms)
    )
  }

  private cancelGone() {
    if (this.gone) clearTimeout(this.gone)
    this.gone = null
  }

  private clearTimers() {
    this.cancelGone()
    for (const t of this.timers.splice(0)) clearInterval(t)
  }
}
