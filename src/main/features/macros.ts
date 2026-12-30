import { shell } from 'electron'

import { log, LogLevel } from '../core/log.js'
import { runInShell } from '../core/platform.js'
import { media } from '../media/manager.js'
import { getClientConfig, getMacros } from './config.js'
import * as shortcuts from './shortcuts.js'
import { sendKeys } from './windowsHelper.js'
import { setMixerMute } from './widgets/mixer.js'

import type { Macro, MacroStep, PlaybackButtonAction } from './configTypes.js'

export async function runPlaybackAction(action: PlaybackButtonAction) {
  const playback = await media.current().catch(() => null)
  const { volumeStep, seekStep } = getClientConfig()
  const seekMs = seekStep * 1000

  switch (action) {
    case 'playPause':
      return media.command({ do: playback?.isPlaying ? 'pause' : 'play' })
    case 'next':
      return media.command({ do: 'next' })
    case 'previous':
      return media.command({ do: 'previous' })
    case 'shuffle':
      return media.command({ do: 'shuffle', on: !playback?.shuffle })
    case 'repeat':
      return media.command({
        do: 'repeat',
        mode: playback?.repeat === 'off' ? 'on' : playback?.repeat === 'on' ? 'one' : 'off'
      })
    case 'like':
      return media.command({ do: 'like', on: !playback?.track.liked })
    case 'volumeUp':
      return media.command({ do: 'volume', value: Math.min(100, (playback?.volume ?? 0) + volumeStep) })
    case 'volumeDown':
      return media.command({ do: 'volume', value: Math.max(0, (playback?.volume ?? 0) - volumeStep) })
    case 'seekForward':
      if (!playback) return
      return media.command({
        do: 'seek',
        ms: Math.min(playback.track.duration.total - 1000, playback.track.duration.current + seekMs)
      })
    case 'seekBackward':
      if (!playback) return
      return media.command({ do: 'seek', ms: playback.track.duration.current - seekMs })
  }
}

export function openShortcut(id: string) {
  const app = shortcuts.list().find(s => s.id === id)
  if (!app) return
  runInShell(app.command)
}

async function runStep(step: MacroStep) {
  switch (step.type) {
    case 'keys':
      await sendKeys(step.keys)
      break
    case 'command':
      runInShell(step.command)
      break
    case 'url':
      if (/^[a-z][a-z0-9+.-]*:/i.test(step.url)) await shell.openExternal(step.url)
      break
    case 'delay':
      await new Promise(r => setTimeout(r, Math.min(Math.max(step.ms, 0), 30000)))
      break
    case 'playback':
      await runPlaybackAction(step.action)
      break
    case 'app':
      openShortcut(step.id)
      break
    case 'mute':
      await setMixerMute(step.target, 'toggle')
      break
  }
}

const running = new Set<string>()

export async function runMacro(id: string): Promise<boolean> {
  const macro = getMacros().find(m => m.id === id)
  if (!macro) return false
  return runMacroDefinition(macro)
}

/** Runs a macro object directly; also used by the desktop app's "Test" button */
export async function runMacroDefinition(macro: Macro): Promise<boolean> {
  const id = macro.id
  if (!Array.isArray(macro.steps)) return false
  if (running.has(id)) return false // ignore double-presses while running

  running.add(id)
  log(`Running macro ${macro.name}`, 'Macros')
  try {
    for (const step of macro.steps) await runStep(step)
    return true
  } catch (err) {
    log(`Macro ${macro.name} failed: ${err}`, 'Macros', LogLevel.ERROR)
    return false
  } finally {
    running.delete(id)
  }
}
