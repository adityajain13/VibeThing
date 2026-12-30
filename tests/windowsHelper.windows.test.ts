import { execFileSync } from 'child_process'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const os = await import('os')
  return {
    app: {
      getPath: () => os.tmpdir(),
      getName: () => 'VibeThing',
      getVersion: () => '0.0.0',
      isPackaged: false
    }
  }
})

// Runs the real PowerShell/C# helper, so it only means something on Windows
describe.skipIf(process.platform !== 'win32')('Windows helper', () => {
  const key = 'HKCU\\System\\GameConfigStore\\Children\\vibething-test'
  let helper: (typeof import('../src/main/features/windowsHelper.js'))['windowsHelper']

  beforeAll(async () => {
    // make this very process look like a game Windows' Game Bar knows about
    execFileSync('reg', ['add', key, '/v', 'MatchedExeFullPath', '/d', process.execPath, '/f'])
    helper = (await import('../src/main/features/windowsHelper.js')).windowsHelper
  })

  afterAll(() => {
    helper?.stop()
    execFileSync('reg', ['delete', key, '/f'])
  })

  it('compiles, finds a running game and reads its icon at full size', async () => {
    const res = await helper.call<{
      ok: boolean
      steam: unknown[]
      others: { path: string; name: string; icon: string | null }[]
    }>('game')
    expect(res?.ok).toBe(true)
    expect(Array.isArray(res!.steam)).toBe(true)
    const game = res!.others.find(o => o.path.toLowerCase() === process.execPath.toLowerCase())
    expect(game?.name).toBeTruthy()
    const png = Buffer.from(game!.icon!, 'base64')
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(256)
  }, 60000)

  it('answers the VLC icon request whether or not VLC is installed', async () => {
    const res = await helper.call<{ ok: boolean; icon: string | null }>('vlcicon')
    expect(res?.ok).toBe(true)
  }, 60000)
})
