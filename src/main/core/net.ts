import net from 'net'

const ONLINE_HOSTS = ['1.1.1.1', '8.8.8.8', '9.9.9.9']
const TIMEOUT_MS = 5000

// Asks the OS for a port that is free right now.
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.unref()
    probe.once('error', reject)
    probe.listen(0, () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

export function portIsFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const probe = net.createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, () => probe.close(() => resolve(true)))
  })
}

function reachable(host: string): Promise<true> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port: 443 })
    socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('timeout')))
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', err => {
      socket.destroy()
      reject(err)
    })
  })
}

// Online if any well-known resolver accepts a connection on 443 within 5 seconds.
export async function online(): Promise<boolean> {
  try {
    await Promise.any(ONLINE_HOSTS.map(reachable))
    return true
  } catch {
    return false
  }
}
