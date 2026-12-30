import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', isPackaged: false, getAppPath: () => '/unused', getVersion: () => '0.0.35' },
  safeStorage: { isEncryptionAvailable: () => false },
  dialog: {}
}))

import { decideMemory, type MemoryMemo } from '../src/main/device/monitor.js'

const fresh: MemoryMemo = { low: false, lastRestart: Number.NEGATIVE_INFINITY }
const MIN = 60 * 1000

describe('decideMemory', () => {
  it('does nothing while memory is comfortable', () => {
    expect(decideMemory(200, fresh, 0).action).toBe('none')
    expect(decideMemory(50, fresh, 0).action).toBe('none')
  })

  it('reloads the page on the first low reading', () => {
    const d = decideMemory(20, fresh, 0)
    expect(d.action).toBe('reload')
    expect(d.memo.low).toBe(true)
  })

  it('restarts the browser when still low at the next check', () => {
    const first = decideMemory(20, fresh, 0)
    const second = decideMemory(20, first.memo, 2 * MIN)
    expect(second.action).toBe('restart')
    expect(second.memo.lastRestart).toBe(2 * MIN)
  })

  it('does not restart more than once every 30 minutes', () => {
    const restarted: MemoryMemo = { low: true, lastRestart: 0 }
    expect(decideMemory(20, restarted, 10 * MIN).action).toBe('none')
    expect(decideMemory(20, restarted, 31 * MIN).action).toBe('restart')
  })

  it('resets the low flag once memory is back over 60 MB', () => {
    const d = decideMemory(80, { low: true, lastRestart: 0 }, 0)
    expect(d.action).toBe('none')
    expect(d.memo.low).toBe(false)
    expect(decideMemory(20, d.memo, 0).action).toBe('reload')
  })
})
