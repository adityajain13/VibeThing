import crypto from 'crypto'
import http from 'http'
import axios from 'axios'
import { shell } from 'electron'

import * as store from '../core/store.js'
import { log, LogLevel } from '../core/log.js'

/**
 * Official Spotify sign-in: Authorization Code with PKCE, so there is no client
 * secret. The Client ID is the only app credential, and it is not secret.
 */

const PORT = 43821
export const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`
const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000
const EXPIRY_MARGIN_MS = 60 * 1000
const CLIENT_ID = /^[0-9a-f]{32}$/i
const SECRET_KEY = 'spotify'

export const SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-library-read',
  'user-library-modify'
]

interface Stored {
  clientId: string
  refreshToken: string
}

interface TokenResponse {
  access_token: string
  expires_in: number
  refresh_token?: string
}

let cached: { token: string; expiresAt: number } | null = null
let refreshing: Promise<string> | null = null
/** Ends a sign-in that is still waiting, so a second try can use the port */
let cancelWaiting: (() => void) | null = null

export function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 48 random bytes make a 64 character verifier, inside the 43-128 range PKCE allows */
export function makePkce(): { verifier: string; challenge: string } {
  const verifier = base64url(crypto.randomBytes(48))
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

export function authorizeUrl(clientId: string, state: string, challenge: string): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: SCOPES.join(' '),
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge
  })
  return `${AUTHORIZE_URL}?${query.toString()}`
}

function readStored(): Stored | null {
  const raw = store.getSecret(SECRET_KEY)
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as Partial<Stored>
    if (typeof s.clientId === 'string' && typeof s.refreshToken === 'string') return s as Stored
  } catch {
    /* treated as signed out below */
  }
  return null
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>VibeThing</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1110;color:#ecebe6;font-family:system-ui,sans-serif">
<p>You can close this tab and go back to VibeThing.</p></body></html>`

/** Runs the temporary local server and resolves with the code Spotify sends back */
function waitForCode(state: string, open: () => void): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let done = false
    const finish = (err: Error | null, code?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      cancelWaiting = null
      server.close()
      if (err) reject(err)
      else resolve(code ?? '')
    }

    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', REDIRECT_URI)
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      // a request with another state is not ours; keep waiting for the right one
      if (url.searchParams.get('state') !== state) {
        res.writeHead(400).end('Sign-in did not match this request.')
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE)
      if (url.searchParams.get('error')) return finish(new Error('Spotify sign-in was declined.'))
      const code = url.searchParams.get('code')
      if (!code) return finish(new Error('Spotify did not send a sign-in code. Try again.'))
      finish(null, code)
    })

    cancelWaiting = () => finish(new Error('Sign-in was started again.'))
    const timer = setTimeout(() => finish(new Error('Spotify sign-in timed out. Try again.')), SIGN_IN_TIMEOUT_MS)

    server.on('error', (err: NodeJS.ErrnoException) => {
      finish(
        err.code === 'EADDRINUSE'
          ? new Error(`Port ${PORT} is in use by another program. Close it and try again.`)
          : err
      )
    })
    server.listen(PORT, '127.0.0.1', () => {
      try {
        open()
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)))
      }
    })
  })
}

async function postToken(form: Record<string, string>): Promise<TokenResponse> {
  const res = await axios.post<TokenResponse>(TOKEN_URL, new URLSearchParams(form).toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 15000,
    validateStatus: () => true
  })
  if (res.status !== 200 || !res.data?.access_token) {
    const error = (res.data as { error?: string } | undefined)?.error
    const err = new Error(`Spotify token request failed (${error ?? res.status})`) as Error & { spotifyError?: string }
    err.spotifyError = error
    throw err
  }
  return res.data
}

/** Spotify turns every request away for an account without Premium, so that is found out at sign-in */
async function hasAccess(token: string): Promise<boolean> {
  const res = await axios
    .get('https://api.spotify.com/v1/me/player', {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
      validateStatus: () => true
    })
    .catch(() => null)
  return res?.status !== 403
}

/** Signs in with the user's browser and stores the refresh token */
export async function signIn(clientId: string): Promise<void> {
  const id = clientId.trim()
  if (!CLIENT_ID.test(id)) {
    throw new Error('That Client ID does not look right. It is 32 letters and numbers from your Spotify app settings.')
  }
  cancelWaiting?.()
  const { verifier, challenge } = makePkce()
  const state = base64url(crypto.randomBytes(16))

  const code = await waitForCode(state, () => {
    void shell.openExternal(authorizeUrl(id, state, challenge))
  })

  let tokens: TokenResponse
  try {
    tokens = await postToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: id,
      code_verifier: verifier
    })
  } catch (err) {
    const e = err as Error & { spotifyError?: string }
    if (e.spotifyError === 'invalid_client') {
      throw new Error('Spotify rejected that Client ID. Check it in your Spotify app settings.')
    }
    throw new Error('Spotify sign-in failed. Try again.')
  }
  if (!tokens.refresh_token) throw new Error('Spotify did not give a refresh token. Try again.')

  if (!(await hasAccess(tokens.access_token))) {
    throw new Error('Spotify only allows this with Premium. Use Windows instead: it works with free Spotify on this PC.')
  }

  store.setSecret(SECRET_KEY, JSON.stringify({ clientId: id, refreshToken: tokens.refresh_token } satisfies Stored))
  cached = { token: tokens.access_token, expiresAt: Date.now() + tokens.expires_in * 1000 }
  log('Signed in to Spotify', 'Spotify')
}

export function signOut(): void {
  store.set(SECRET_KEY, undefined)
  cached = null
  log('Signed out of Spotify', 'Spotify', LogLevel.INFO)
}

export function state(): { signedIn: boolean; clientId: string | null } {
  const stored = readStored()
  return { signedIn: !!stored, clientId: stored?.clientId ?? null }
}

/** A valid access token. Concurrent callers share one refresh. Throws 'spotify_signed_out' when not signed in. */
export async function accessToken(force = false): Promise<string> {
  if (!force && cached && Date.now() < cached.expiresAt - EXPIRY_MARGIN_MS) return cached.token
  if (!refreshing) refreshing = refresh().finally(() => (refreshing = null))
  return refreshing
}

async function refresh(): Promise<string> {
  const stored = readStored()
  if (!stored) throw new Error('spotify_signed_out')
  let tokens: TokenResponse
  try {
    tokens = await postToken({
      grant_type: 'refresh_token',
      refresh_token: stored.refreshToken,
      client_id: stored.clientId
    })
  } catch (err) {
    if ((err as { spotifyError?: string }).spotifyError === 'invalid_grant') {
      signOut()
      throw new Error('spotify_signed_out')
    }
    throw err
  }
  // Spotify may rotate the refresh token; the old one stops working then
  if (tokens.refresh_token && tokens.refresh_token !== stored.refreshToken) {
    store.setSecret(SECRET_KEY, JSON.stringify({ ...stored, refreshToken: tokens.refresh_token } satisfies Stored))
  }
  cached = { token: tokens.access_token, expiresAt: Date.now() + tokens.expires_in * 1000 }
  return tokens.access_token
}
