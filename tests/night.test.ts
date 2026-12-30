import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => new Map<string, unknown>())
const calls = vi.hoisted(() => [] as string[])

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp' } }))
vi.mock('../src/main/core/store.js', () => ({ get: (k: string) => store.get(k) ?? null, onChange: () => () => {} }))
vi.mock('../src/main/device/carthing.js', () => ({
  brightness: {
    setAuto: async (on: boolean) => void calls.push(`auto ${on}`),
    fade: async (v: number) => void calls.push(`fade ${v}`)
  }
}))
const night = vi.hoisted(() => ({ enabled: true, start: '00:00', end: '23:59', brightness: 5, clockOnly: true }))
vi.mock('../src/main/features/config.js', () => ({ getClientConfig: () => ({ behaviour: { night } }) }))

import { applyBrightness, checkNight, endNight, isNightTime } from '../src/main/features/night'
import { setAsleep } from '../src/main/device/backlight'

beforeEach(async () => {
  setAsleep(false)
  night.start = '00:00'
  await endNight()
  store.clear()
  calls.length = 0
})

describe('brightness', () => {
  it('goes through midnight', () => {
    expect(isNightTime('23:00', '07:00', new Date(2026, 0, 1, 2))).toBe(true)
    expect(isNightTime('23:00', '07:00', new Date(2026, 0, 1, 12))).toBe(false)
  })

  it('is auto unless turned off, and the manual level otherwise', async () => {
    await applyBrightness()
    store.set('autoBrightness', false)
    store.set('brightness', 0.7)
    await applyBrightness()
    expect(calls).toEqual(['auto true', 'fade 0.7'])
  })

  it('is dimmed at night, also after waking up at night', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 12) })
    await checkNight()
    expect(calls).toEqual(['auto false', 'fade 0.05'])
    calls.length = 0
    setAsleep(true)
    await applyBrightness()
    expect(calls).toEqual([])
    setAsleep(false)
    await applyBrightness()
    expect(calls).toEqual(['auto false', 'fade 0.05'])
    vi.useRealTimers()
  })
})
