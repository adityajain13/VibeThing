import WebSocket from 'ws'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp' } }))

import type { Client } from '../src/main/server/clients'
import { hasSubscribers, publish, registerProvider, setSubscriptions, stopAllProviders } from '../src/main/server/topics'

/** Enough of a socket for topics: open, signed in, and a send spy */
function fakeClient(authenticated = true): Client & { sent: string[] } {
  const sent: string[] = []
  const ws = {
    readyState: WebSocket.OPEN,
    authenticated,
    send: (text: string) => sent.push(text),
    once: () => undefined,
    sent
  }
  return ws as unknown as Client & { sent: string[] }
}

describe('topics', () => {
  it('runs a provider only while a signed-in client subscribes to it', async () => {
    const start = vi.fn()
    const stop = vi.fn()
    registerProvider({ topic: 'weather-test', start, stop, latest: () => ({ temp: 3 }) })

    const client = fakeClient()
    await setSubscriptions(client, ['weather-test'])
    expect(start).toHaveBeenCalledTimes(1)
    expect(hasSubscribers('weather-test')).toBe(true)
    expect(client.sent).toContain(JSON.stringify({ type: 'weather-test', data: { temp: 3 } }))

    publish('weather-test', { temp: 4 })
    expect(client.sent).toContain(JSON.stringify({ type: 'weather-test', data: { temp: 4 } }))

    await setSubscriptions(client, [])
    expect(stop).toHaveBeenCalledTimes(1)
    await stopAllProviders()
  })

  it('ignores topics nobody registered and sends nothing to unsigned clients', async () => {
    registerProvider({ topic: 'silent-test', start: () => undefined, stop: () => undefined, latest: () => null })
    const stranger = fakeClient(false)
    await setSubscriptions(stranger, ['silent-test', 'unknown-topic'])
    expect(hasSubscribers('silent-test')).toBe(false)
    publish('silent-test', 1)
    expect(stranger.sent).toEqual([])
    await stopAllProviders()
  })
})
