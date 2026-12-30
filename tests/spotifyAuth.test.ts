import crypto from 'crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const secrets = vi.hoisted(() => new Map<string, string>())
const post = vi.hoisted(() => vi.fn())

vi.mock('axios', () => ({ default: { post, get: vi.fn(), request: vi.fn() } }))
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp', getAppPath: () => '/tmp' },
  shell: { openExternal: vi.fn() }
}))
vi.mock('../src/main/core/store.js', () => ({
  get: () => null,
  set: (key: string) => secrets.delete(key),
  getSecret: (key: string) => secrets.get(key) ?? null,
  setSecret: (key: string, value: string) => secrets.set(key, value),
  onChange: () => () => undefined
}))

import {
  accessToken,
  authorizeUrl,
  base64url,
  makePkce,
  signIn,
  signOut,
  state
} from '../src/main/media/spotifyAuth'

const CLIENT_ID = '0123456789abcdef0123456789abcdef'

beforeEach(() => {
  secrets.clear()
  post.mockReset()
  signOut()
})

describe('PKCE', () => {
  it('makes a 64 character verifier whose challenge is the base64url SHA-256 of it', () => {
    const { verifier, challenge } = makePkce()
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{64}$/)
    const expected = crypto.createHash('sha256').update(verifier).digest('base64url')
    expect(challenge).toBe(expected)
    expect(base64url(Buffer.from([0xfb, 0xff]))).toBe('-_8')
  })

  it('builds the authorize URL with the fixed redirect and the scopes', () => {
    const url = new URL(authorizeUrl(CLIENT_ID, 'st', 'chal'))
    expect(url.origin + url.pathname).toBe('https://accounts.spotify.com/authorize')
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:43821/callback')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('scope')).toContain('user-modify-playback-state')
    expect(url.searchParams.get('scope')).toContain('user-library-modify')
  })
})

describe('sign-in', () => {
  it('refuses a Client ID that is not 32 hex characters before opening anything', async () => {
    await expect(signIn('not-an-id')).rejects.toThrow(/Client ID/)
    expect(secrets.size).toBe(0)
  })
})

describe('tokens', () => {
  it('reports signed out when nothing is stored', async () => {
    expect(state()).toEqual({ signedIn: false, clientId: null })
    await expect(accessToken()).rejects.toThrow('spotify_signed_out')
  })

  it('refreshes once for concurrent callers and saves a rotated refresh token', async () => {
    secrets.set('spotify', JSON.stringify({ clientId: CLIENT_ID, refreshToken: 'old-refresh' }))
    post.mockResolvedValue({
      status: 200,
      data: { access_token: 'access-1', expires_in: 3600, refresh_token: 'new-refresh' }
    })

    const [a, b] = await Promise.all([accessToken(), accessToken()])
    expect(a).toBe('access-1')
    expect(b).toBe('access-1')
    expect(post).toHaveBeenCalledTimes(1)
    expect(JSON.parse(secrets.get('spotify')!)).toEqual({ clientId: CLIENT_ID, refreshToken: 'new-refresh' })
    expect(state()).toEqual({ signedIn: true, clientId: CLIENT_ID })

    // cached: no second request
    expect(await accessToken()).toBe('access-1')
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('signs out and reports spotify_signed_out when the refresh token is revoked', async () => {
    secrets.set('spotify', JSON.stringify({ clientId: CLIENT_ID, refreshToken: 'revoked' }))
    post.mockResolvedValue({ status: 400, data: { error: 'invalid_grant' } })

    await expect(accessToken()).rejects.toThrow('spotify_signed_out')
    expect(secrets.has('spotify')).toBe(false)
  })
})
