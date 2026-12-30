import { log } from '../core/log.js'
import { getVlcSettings, vlcArt, vlcCommand, vlcHasMedia, vlcStatus, vlcToPlayback, type VlcStatus } from './vlc.js'
import type { PlaybackData } from './types.js'

export type VlcChange = 'started' | 'changed' | 'stopped'

/** Position drift (ms) that is worth pushing even when nothing else changed */
const DRIFT_MS = 2000
/** VLC needs a moment to apply a command before its status shows it */
const SETTLE_MS = 150

/**
 * VLC, through its web interface, takes over the card while it plays. VLC's
 * own status is the source of truth for that time, so this only reports changes.
 */
export class VlcSession {
  active = false
  private status: VlcStatus | null = null
  private at = 0
  private sig = ''

  constructor(private readonly native: () => { playing: boolean; hasNative: boolean }) {}

  /** The status while VLC is in charge, else null */
  current(): VlcStatus | null {
    return this.active ? this.status : null
  }

  /** Playback as VLC reports it, advanced to `now` */
  data(now = Date.now()): PlaybackData {
    if (!this.status) return null
    const data = vlcToPlayback(this.status)
    if (data.isPlaying) {
      const t = data.track.duration
      t.current = Math.min(t.total || Infinity, t.current + (now - this.at))
    }
    return data
  }

  art(): Promise<Buffer | null> {
    return vlcArt(this.current())
  }

  /** Reads VLC and reports what changed, or null when nothing did */
  async poll(): Promise<VlcChange | null> {
    if (!getVlcSettings().enabled) return this.deactivate()
    const s = await vlcStatus()
    const { playing: nativePlaying, hasNative } = this.native()
    const active = vlcHasMedia(s) && (s.state === 'playing' || (!nativePlaying && (this.active || !hasNative)))
    if (!active) return this.deactivate()

    const before = this.data()
    this.status = s
    this.at = Date.now()
    const data = this.data()!
    const sig = [data.track.id, data.isPlaying, data.volume, data.shuffle, data.repeat, Math.round(data.track.duration.total / 1000)].join('|')
    const drift = before ? Math.abs(before.track.duration.current - data.track.duration.current) : Infinity
    if (!this.active) {
      this.active = true
      this.sig = sig
      log(`Using VLC: ${data.track.name}`, 'Native')
      return 'started'
    }
    if (sig !== this.sig || drift > DRIFT_MS) {
      this.sig = sig
      return 'changed'
    }
    return null
  }

  /** Sends a command, waits for VLC to apply it, then reports what changed */
  async command(name: string, val?: string | number): Promise<VlcChange | null> {
    await vlcCommand(name, val)
    await new Promise(r => setTimeout(r, SETTLE_MS))
    this.sig = ''
    return this.poll()
  }

  forget(): void {
    this.active = false
    this.status = null
    this.sig = ''
  }

  private deactivate(): VlcChange | null {
    if (!this.active) return null
    this.forget()
    log('VLC stopped; back to Windows media', 'Native')
    return 'stopped'
  }
}
