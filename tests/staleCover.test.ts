import { describe, expect, it } from 'vitest'

import { StaleCoverGuard } from '../src/main/lib/playback/staleCover'

const cover = (name: string) => Buffer.from(`image-${name}`)

describe('StaleCoverGuard', () => {
  it('drops the old cover in a browser when a new title arrives with the same image', () => {
    const guard = new StaleCoverGuard()
    const old = cover('video-a')
    expect(guard.filter(old, 'Video A', 'firefox.exe')).toEqual(old)
    expect(guard.filter(old, 'Video B', 'firefox.exe')).toBeNull()
  })

  it('uses the real cover once it arrives for the new title', () => {
    const guard = new StaleCoverGuard()
    guard.filter(cover('video-a'), 'Video A', 'chrome.exe')
    expect(guard.filter(cover('video-a'), 'Video B', 'chrome.exe')).toBeNull()
    const real = cover('video-b')
    expect(guard.filter(real, 'Video B', 'chrome.exe')).toEqual(real)
  })

  it('treats the Firefox app id as a browser', () => {
    const guard = new StaleCoverGuard()
    guard.filter(cover('x'), 'One', '308046B0AF4A39CB')
    expect(guard.filter(cover('x'), 'Two', '308046B0AF4A39CB')).toBeNull()
  })

  it('keeps the same cover for a Spotify album across tracks', () => {
    const guard = new StaleCoverGuard()
    const album = cover('album')
    expect(guard.filter(album, 'Track 1', 'Spotify.exe')).toEqual(album)
    expect(guard.filter(album, 'Track 2', 'Spotify.exe')).toEqual(album)
  })

  it('keeps the cover when the same title repeats', () => {
    const guard = new StaleCoverGuard()
    const img = cover('same')
    expect(guard.filter(img, 'Video A', 'firefox.exe')).toEqual(img)
    expect(guard.filter(img, 'Video A', 'firefox.exe')).toEqual(img)
  })

  it('returns null when there is no image', () => {
    expect(new StaleCoverGuard().filter(null, 'Video A', 'firefox.exe')).toBeNull()
  })
})
