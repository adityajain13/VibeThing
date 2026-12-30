import WebSocket from 'ws'

/** A connected CarThing or desktop window, once the socket is open */
export interface Client extends WebSocket {
  authenticated?: boolean
  subscriptions?: Set<string>
}

/** Every open connection, signed in or not */
export const clients = new Set<Client>()

/** Sends one message. Messages carry an action only when the request had one. */
export function send(ws: Client, type: string, data: unknown, action?: string): void {
  if (ws.readyState !== WebSocket.OPEN) return
  ws.send(JSON.stringify(action ? { type, action, data } : { type, data }))
}

/** Pushes to every signed-in, open client */
export function broadcast(type: string, data: unknown, action?: string): void {
  for (const ws of clients) {
    if (ws.authenticated) send(ws, type, data, action)
  }
}
