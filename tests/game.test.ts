import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', getName: () => 'VibeThing', getAppPath: () => '/tmp' },
  dialog: {},
  BrowserWindow: { getFocusedWindow: () => null }
}))
vi.mock('../src/main/lib/storage.js', () => ({ getStorageValue: () => null }))

import { pickGame, splitList, type GameResponse } from '../src/main/lib/game'

const DEFAULT_IGNORE = splitList('Wallpaper Engine, Lossless Scaling, SteamVR, Steamworks Common Redistributables')

const STEAM_EXE = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Wallpaper Engine\\wallpaper32.exe'

describe('splitList', () => {
  it('splits, trims, lowercases and drops empty parts', () => {
    expect(splitList(' Portal 2 ,, Steam VR ,')).toEqual(['portal 2', 'steam vr'])
  })
})

describe('pickGame', () => {
  it('returns null when nothing is running', () => {
    const res: GameResponse = { ok: true, steam: [], others: [] }
    expect(pickGame(res, DEFAULT_IGNORE)).toBeNull()
  })

  it('returns a non-Steam game from the Game Bar list', () => {
    const res: GameResponse = {
      ok: true,
      others: [{ path: 'D:\\Games\\Celeste\\Celeste.exe', name: 'Celeste', icon: 'abc' }]
    }
    expect(pickGame(res, DEFAULT_IGNORE)).toEqual({
      key: 'exe:d:\\games\\celeste\\celeste.exe',
      name: 'Celeste',
      source: 'exe',
      icon: 'abc'
    })
  })

  it('prefers a running Steam game over other games', () => {
    const res: GameResponse = {
      ok: true,
      steam: [{ id: '730', name: 'Counter-Strike 2' }],
      others: [{ path: 'D:\\Games\\Celeste\\Celeste.exe', name: 'Celeste' }]
    }
    expect(pickGame(res, DEFAULT_IGNORE)).toEqual({
      key: 'steam:730',
      name: 'Counter-Strike 2',
      source: 'steam',
      steamId: '730'
    })
  })

  it('skips an ignored Steam game by name and goes on to the next', () => {
    const res: GameResponse = {
      ok: true,
      steam: [
        { id: '250820', name: 'SteamVR' },
        { id: '730', name: 'Counter-Strike 2' }
      ]
    }
    expect(pickGame(res, DEFAULT_IGNORE)?.steamId).toBe('730')
  })

  it('skips an ignored Steam game by app id', () => {
    const res: GameResponse = { ok: true, steam: [{ id: '620', name: 'Portal 2' }] }
    expect(pickGame(res, splitList('620'))).toBeNull()
  })

  it('does not bring an ignored Steam game back through its exe path', () => {
    const res: GameResponse = {
      ok: true,
      steam: [{ id: '431960', name: 'Wallpaper Engine' }],
      others: [{ path: STEAM_EXE, name: 'Wallpaper Engine' }]
    }
    expect(pickGame(res, DEFAULT_IGNORE)).toBeNull()
  })

  it('skips an ignored non-Steam game by name or exe name', () => {
    const res: GameResponse = {
      ok: true,
      others: [{ path: 'D:\\Tools\\LosslessScaling.exe', name: 'Lossless Scaling' }]
    }
    expect(pickGame(res, DEFAULT_IGNORE)).toBeNull()
    expect(pickGame({ ok: true, others: [{ path: 'D:\\x\\Foo.exe', name: 'Foo' }] }, ['foo.exe'])).toBeNull()
  })
})
