import { execFileSync, spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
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

  it('finds a Java game by its window, with the window icon', async () => {
    // a small window in a program called javaw.exe stands in for Minecraft
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modrinth-test-'))
    const exe = path.join(dir, 'javaw.exe')
    const code = `using System.Windows.Forms; static class P { [System.STAThread] static void Main() { Application.Run(new Form { Text = "Minecraft* 1.21.4 - Singleplayer" }); } }`
    execFileSync('powershell.exe', ['-NoProfile', '-Command',
      `Add-Type -TypeDefinition '${code}' -ReferencedAssemblies System.Windows.Forms -OutputAssembly '${exe}' -OutputType WindowsApplication`])
    const game = spawn(exe)
    try {
      type Java = { path: string; title: string; minecraft: boolean; icon: string | null }
      let found: Java | undefined
      for (let i = 0; i < 20 && !found; i++) {
        await new Promise(r => setTimeout(r, 500))
        const res = await helper.call<{ java: Java[] }>('game')
        found = res?.java.find(j => j.path.toLowerCase().endsWith('javaw.exe'))
      }
      expect(found).toMatchObject({ title: 'Minecraft* 1.21.4 - Singleplayer', minecraft: true })
      const png = Buffer.from(found!.icon!, 'base64')
      expect(png.subarray(1, 4).toString()).toBe('PNG')
    } finally {
      game.kill()
    }
  }, 60000)

  it('answers the VLC icon request whether or not VLC is installed', async () => {
    const res = await helper.call<{ ok: boolean; icon: string | null }>('vlcicon')
    expect(res?.ok).toBe(true)
  }, 60000)
})
