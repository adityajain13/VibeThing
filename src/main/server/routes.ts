import { app, nativeImage, Notification } from 'electron'

import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'
import { lockPc } from '../core/platform.js'
import { carThing } from '../device/carthing.js'
import { media } from '../media/manager.js'
import { getLyrics } from '../features/lyrics.js'
import { getClientConfig, getPublicMacros } from '../features/config.js'
import { clearUnread } from '../features/widgets/notifications.js'
import { applyBrightness, nightMessage } from '../features/night.js'
import { setAsleep } from '../device/backlight.js'
import { openShortcut, runMacro, runPlaybackAction } from '../features/macros.js'
import * as screensaver from '../features/screensaver.js'
import * as shortcuts from '../features/shortcuts.js'
import { setMixerMute, setMixerVolume } from '../features/widgets/mixer.js'
import type { PlaybackButtonAction } from '../features/configTypes.js'
import { send, type Client } from './clients.js'
import { formatNow } from './clock.js'
import { setSubscriptions } from './topics.js'

/**
 * Every message the CarThing and the desktop app send. A handler's return value
 * is sent back under the request's type and action, unless it is undefined.
 * Handlers that answer with another type call `send` themselves.
 */
export type Handler = (client: Client, data: unknown) => unknown | Promise<unknown>

const table = new Map<string, Handler>()

export function on(type: string, handler: Handler): void
export function on(type: string, action: string, handler: Handler): void
export function on(type: string, actionOrHandler: string | Handler, handler?: Handler): void {
  if (typeof actionOrHandler === 'function') table.set(type, actionOrHandler)
  else if (handler) table.set(`${type}/${actionOrHandler}`, handler)
}

/** Covers over this many px are shrunk to it, so the CarThing gets less data */
const COVER_MAX_PX = 480
const COVER_JPEG_QUALITY = 85

export function shrinkCover(buf: Buffer): Buffer {
  let img = nativeImage.createFromBuffer(buf)
  if (img.isEmpty()) return buf
  const { width, height } = img.getSize()
  if (Math.max(width, height) > COVER_MAX_PX) img = img.resize(width >= height ? { width: COVER_MAX_PX } : { height: COVER_MAX_PX })
  const jpeg = img.toJPEG(COVER_JPEG_QUALITY)
  return jpeg.length < buf.length ? jpeg : buf
}

const fields = (d: unknown): Record<string, unknown> => (d && typeof d === 'object' ? (d as Record<string, unknown>) : {})
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function configPayload() {
  return { ...getClientConfig(), macros: getPublicMacros() }
}

function appImage(id: string) {
  const img = shortcuts.image(id)
  if (!img) return undefined
  // the picture is a PNG, but the CarThing shows it by content, so the label is kept as it has always been
  return { id, image: `data:image/jpeg;base64,${img.toString('base64')}` }
}

on('ping', c => send(c, 'pong', 'pong'))
on('version', () => app.getVersion())
on('time', () => formatNow())
on('config', () => configPayload())
on('night', () => nightMessage())
on('subscribe', (c, topics) =>
  setSubscriptions(c, Array.isArray(topics) ? topics.filter((t): t is string => typeof t === 'string') : [])
)

on('apps', () => shortcuts.list())
on('apps', 'open', (_c, id) => void openShortcut(String(id)))
on('apps', 'image', (_c, id) => appImage(String(id)))

on('macros', 'run', async (c, id) => {
  const ok = await runMacro(String(id))
  send(c, 'macros', { id, ok }, 'result')
})
on('macros', 'playback', (_c, action) => runPlaybackAction(action as PlaybackButtonAction))

on('unread', 'clear', () => clearUnread())

on('mixer', 'volume', (_c, d) => {
  const { id, volume } = fields(d)
  if (typeof id === 'string' && typeof volume === 'number') return setMixerVolume(id, volume)
  return undefined
})
on('mixer', 'mute', (_c, d) => {
  const { id, muted } = fields(d)
  if (typeof id === 'string' && (typeof muted === 'boolean' || muted === 'toggle')) return setMixerMute(id, muted)
  return undefined
})

on('lyrics', async () => {
  const playback = await media.current()
  if (!playback) return null
  const { name, artists, album, duration } = playback.track
  return getLyrics({ name, artists, album, durationMs: duration.total })
})

on('playback', () => media.current())
on('playback', 'play', () => media.command({ do: 'play' }))
on('playback', 'pause', () => media.command({ do: 'pause' }))
on('playback', 'next', () => media.command({ do: 'next' }))
on('playback', 'previous', () => media.command({ do: 'previous' }))
on('playback', 'volume', (_c, d) => {
  const value = finite(fields(d).volume)
  if (value !== null) return media.command({ do: 'volume', value })
  return undefined
})
on('playback', 'seek', (_c, d) => {
  const ms = finite(fields(d).position)
  if (ms !== null) return media.command({ do: 'seek', ms })
  return undefined
})
on('playback', 'shuffle', (_c, d) => media.command({ do: 'shuffle', on: fields(d).state === true }))
on('playback', 'repeat', (_c, d) => {
  const mode = fields(d).state
  if (mode === 'off' || mode === 'on' || mode === 'one') return media.command({ do: 'repeat', mode })
  return undefined
})
on('playback', 'like', (_c, d) => media.command({ do: 'like', on: fields(d).state === true }))
on('playback', 'queue', () => media.queue())
on('playback', 'image', async () => {
  const img = await media.image()
  return img ? shrinkCover(img).toString('base64') : null
})

on('screensaver', () => ({ sleepMethod: store.get('sleepMethod') || 'sleep' }))
on('screensaver', 'getImage', (c) => {
  const img = screensaver.image()
  if (!img?.length) return undefined
  send(c, 'screensaver', { image: `data:image/png;base64,${img.toString('base64')}` }, 'image')
})

on('sleep', async c => {
  const method = store.get<string>('sleepMethod') ?? 'sleep'
  setAsleep(true)
  send(c, 'sleep', method)
  await carThing.brightness.setAuto(false)
  if (method === 'sleep') await carThing.brightness.fade(0)
  else if (method === 'screensaver') await carThing.brightness.fade(0.1)
})
on('wake', async () => {
  setAsleep(false)
  await applyBrightness()
})

on('timer', 'done', (_c, ms) => {
  if (!Notification.isSupported()) return
  const mins = typeof ms === 'number' ? Math.round(ms / 60000) : null
  new Notification({
    title: "Time's up",
    body: mins ? `Your ${mins}-minute timer on the CarThing finished.` : 'Your CarThing timer finished.',
    silent: false
  }).show()
})

on('lock', () => lockPc())
on('reboot', () => carThing.reboot())
on('restore', async () => {
  store.set('installAutomatically', false)
  await carThing.restore()
})
on('update', () => carThing.install())

/** Runs the handler for one request and sends back its result */
export async function dispatch(client: Client, type: string, action: string | undefined, data: unknown): Promise<void> {
  const key = action ? `${type}/${action}` : type
  const handler = table.get(key)
  if (!handler) {
    log(`No handler for ${key}`, 'Server', LogLevel.DEBUG)
    return
  }
  try {
    const result = await handler(client, data)
    if (result !== undefined) send(client, type, result, action)
  } catch (err) {
    log(`${key} failed: ${err instanceof Error ? err.message : String(err)}`, 'Server', LogLevel.ERROR)
  }
}
