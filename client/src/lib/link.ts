import { useEffect, useRef, useSyncExternalStore } from 'react'

import { isPreview, PreviewSocket } from '@/lib/preview.ts'

/** Connection state. `ready` means the PC accepted the password. */
export interface LinkState {
  ready: boolean
  /** Has been ready at least once in this page load */
  everReady: boolean
}

export type LinkListener = (data: unknown, action?: string) => void

const PC_ADDRESS = 'ws://localhost:1337'
const PING_MS = 5000
const SILENT_MS = 15000
const AUTH_RETRY_MS = 2000
/** Reconnect delays: quick at first, then settle at 5 s */
const BACKOFF_MS = [1000, 2000, 5000]

let state: LinkState = { ready: false, everReady: false }
let socket: WebSocket | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let lastHeard = 0
let failures = 0

const stateListeners = new Set<() => void>()
const messageListeners = new Map<string, Set<LinkListener>>()

function setState(next: LinkState) {
  state = next
  stateListeners.forEach(fn => fn())
}

export function getLinkState(): LinkState {
  return state
}

/** Calls fn whenever the connection state changes. Returns the unsubscribe. */
export function subscribe(fn: () => void): () => void {
  stateListeners.add(fn)
  return () => {
    stateListeners.delete(fn)
  }
}

/** Sends one message. Dropped quietly when the PC isn't connected and ready. */
export function send(type: string, data?: unknown, action?: string) {
  if (!socket || !state.ready) return
  socket.send(JSON.stringify({ type, action, data }))
}

/** Listens for one message type. Returns the unsubscribe. */
export function on(type: string, fn: LinkListener): () => void {
  const set = messageListeners.get(type) ?? new Set<LinkListener>()
  messageListeners.set(type, set)
  set.add(fn)
  return () => {
    set.delete(fn)
  }
}

function nextDelay() {
  const ms = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)]
  failures += 1
  return ms
}

function scheduleConnect(ms: number) {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = setTimeout(() => {
    retryTimer = null
    connect()
  }, ms)
}

/** Closes the current socket, if any, and connects again later. */
function drop(delay?: number) {
  const old = socket
  socket = null
  if (pingTimer) {
    clearInterval(pingTimer)
    pingTimer = null
  }
  if (old) {
    old.onopen = null
    old.onclose = null
    try {
      old.close()
    } catch {
      /* already closed */
    }
  }
  if (state.ready) setState({ ready: false, everReady: state.everReady })
  scheduleConnect(delay ?? nextDelay())
}

function markReady() {
  if (state.ready) return
  failures = 0
  setState({ ready: true, everReady: true })
}

/** The device opens this page from a file, which fetch() cannot read; XMLHttpRequest can */
function readPassword(done: (password: string | null) => void) {
  const req = new XMLHttpRequest()
  req.open('GET', './ws-password')
  // a file has no status code, so success is having text
  req.onload = () => done((req.status === 0 || req.status === 200) && req.responseText ? req.responseText.trim() : null)
  req.onerror = () => done(null)
  try {
    req.send()
  } catch {
    done(null)
  }
}

function authenticate(s: WebSocket) {
  readPassword(password => {
    if (socket !== s) return
    if (password) s.send(JSON.stringify({ type: 'auth', data: password }))
    else drop()
  })
}

/** Watchdog: pings while ready, and drops the socket after 15 s of silence */
function watch() {
  const s = socket
  if (!s) return
  if (Date.now() - lastHeard > SILENT_MS) return drop()
  if (state.ready) s.send(JSON.stringify({ type: 'ping' }))
}

function receive(s: WebSocket, e: MessageEvent) {
  if (socket !== s) return
  lastHeard = Date.now()

  let msg: { type?: string; action?: string; data?: unknown }
  try {
    msg = JSON.parse(e.data as string)
  } catch {
    return
  }
  const type = msg.type
  if (!type) return

  if (type === 'reload') return window.location.reload()

  if (type === 'auth') {
    if (msg.data === 'Authenticated') markReady()
    return
  }
  if (type === 'error' && msg.data === 'Unauthorized') {
    // the password on disk may have changed: read it again shortly
    return drop(AUTH_RETRY_MS)
  }
  if (!state.ready) return

  messageListeners.get(type)?.forEach(fn => fn(msg.data, msg.action))
}

/** Opens the one socket (or the preview's fake one). Does nothing if one exists. */
export function connect() {
  if (socket) return
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = null
  }

  const s = (isPreview ? new PreviewSocket() : new WebSocket(PC_ADDRESS)) as unknown as WebSocket
  socket = s
  lastHeard = Date.now()

  s.onopen = () => {
    if (socket !== s) return
    if (isPreview) return markReady()
    authenticate(s)
  }
  s.onclose = () => {
    if (socket === s) drop()
  }
  s.addEventListener('message', e => receive(s, e as MessageEvent))

  if (pingTimer) clearInterval(pingTimer)
  pingTimer = setInterval(watch, PING_MS)
}

/** React: the connection state, re-rendering when it changes */
export function useLink(): LinkState {
  return useSyncExternalStore(subscribe, getLinkState)
}

/** React: runs fn for each message of this type. Always sees the latest fn. */
export function useMessage(type: string, fn: LinkListener) {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => on(type, (data, action) => latest.current(data, action)), [type])
}
